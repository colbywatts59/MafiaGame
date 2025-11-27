// Load environment variables from .env file
require('dotenv').config();

const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const os = require('os');
const { Ollama } = require('ollama');
const fetch = require('node-fetch');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

const PORT = process.env.PORT || 3000;

// Serve static files from public directory
app.use(express.static(path.join(__dirname, 'public')));

// Parse JSON bodies
app.use(express.json());

// Routes
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/host', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'host.html'));
});

// ElevenLabs TTS proxy endpoint (keeps API key server-side)
app.post('/api/tts/elevenlabs', async (req, res) => {
  const { text } = req.body;
  const apiKey = process.env.ELEVENLABS_API_KEY;
  
  if (!apiKey) {
    return res.status(500).json({ error: 'ElevenLabs API key not configured' });
  }
  
  if (!text) {
    return res.status(400).json({ error: 'Text is required' });
  }
  
  try {
    // Use a good default voice (Rachel is a popular free voice)
    const voiceId = '21m00Tcm4TlvDq8ikWAM'; // Rachel - a good default voice
    
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: {
        'Accept': 'audio/mpeg',
        'Content-Type': 'application/json',
        'xi-api-key': apiKey
      },
      body: JSON.stringify({
        text: text,
        model_id: 'eleven_turbo_v2_5', // Updated model available on free tier
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.75
        }
      })
    });
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('ElevenLabs API error:', response.status, errorData);
      return res.status(response.status).json({ error: 'ElevenLabs API error', details: errorData });
    }
    
    // Get the audio buffer and send it to the client
    const buffer = await response.buffer();
    
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Disposition', 'inline; filename="speech.mp3"');
    res.setHeader('Content-Length', buffer.length);
    
    res.send(buffer);
  } catch (error) {
    console.error('Error proxying ElevenLabs TTS:', error);
    res.status(500).json({ error: 'Internal server error', message: error.message });
  }
});

// Get local IP address
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

// Game state
const Game = require('./game');
let game = null;
let waitingForSpeech = false;
let speechCompleteHandler = null;
let storyService = 'ollama'; // Default to Ollama

// Socket.io connection handling
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  // Player joins lobby or reconnects
  socket.on('join-lobby', (playerName) => {
    if (!game) {
      game = new Game();
    }

    // Check if this is a reconnection (player with same name exists)
    const existingPlayer = game.reconnectPlayer(playerName, socket.id);
    if (existingPlayer) {
      // Player reconnected - restore their session
      socket.join('game');
      socket.emit('joined-lobby', { playerId: socket.id, playerName, reconnected: true });
      
      // Send current game state if game has started
      if (game.phase !== 'lobby') {
        socket.emit('game-started', {
          players: game.getPlayers(),
          phase: game.phase,
          dayNumber: game.dayNumber
        });
        
        // Also send current phase-specific state
        if (game.phase === 'day') {
          socket.emit('day-started', {
            phase: game.phase,
            dayNumber: game.dayNumber,
            alivePlayers: game.getAlivePlayers().map(p => ({ id: p.socketId, name: p.name })),
            lastElimination: null
          });
        } else if (game.phase === 'night') {
          socket.emit('night-started', {
            phase: game.phase,
            dayNumber: game.dayNumber
          });
          
          // Send night actions if needed
          if (existingPlayer.alive && existingPlayer.role !== 'civilian') {
            const availableTargets = existingPlayer.role === 'nurse' 
              ? game.getAlivePlayers().map(p => ({ id: p.socketId, name: p.name }))
              : game.getAlivePlayers()
                  .filter(p => p.socketId !== socket.id)
                  .map(p => ({ id: p.socketId, name: p.name }));
            
            socket.emit('night-action-required', {
              role: existingPlayer.role,
              availableTargets: availableTargets
            });
          }
        }
      }
      
      // Send to all connected sockets so host can see updates
      io.emit('lobby-update', { players: game.getPlayers() });
      console.log(`Player ${playerName} reconnected successfully`);
      return;
    }

    // New player joining - only allow in lobby
    if (game.phase !== 'lobby') {
      socket.emit('error', { message: 'Game has already started. If you were playing, make sure you use the exact same name you used when you joined.' });
      return;
    }

    const player = game.addPlayer(socket.id, playerName);
    if (player) {
      socket.join('game');
      socket.emit('joined-lobby', { playerId: socket.id, playerName, reconnected: false });
      // Send to all connected sockets so host can see updates
      io.emit('lobby-update', { players: game.getPlayers() });
    } else {
      socket.emit('error', { message: 'Name already taken or game full' });
    }
  });

  // Host sets story service preference
  socket.on('set-story-service', (service) => {
    if (service === 'ollama' || service === 'openai') {
      storyService = service;
      console.log('Story service set to:', storyService);
    }
  });

  // Host sets TTS service preference
  socket.on('set-tts-service', (data) => {
    const { service } = data;
    if (service === 'browser' || service === 'elevenlabs') {
      // Check if ElevenLabs is available (API key configured)
      const elevenlabsAvailable = !!process.env.ELEVENLABS_API_KEY;
      
      // Broadcast to all clients (no API key needed - it's server-side)
      io.emit('tts-service-updated', { 
        service: service === 'elevenlabs' && !elevenlabsAvailable ? 'browser' : service,
        available: elevenlabsAvailable
      });
      console.log('TTS service set to:', service, elevenlabsAvailable ? '(ElevenLabs available)' : '(ElevenLabs not configured, using browser)');
    }
  });

  // Host starts game
  socket.on('start-game', (roleConfig) => {
    if (!game || game.phase !== 'lobby') {
      socket.emit('error', { message: 'Game cannot be started' });
      return;
    }

    if (game.players.length < 3) {
      socket.emit('error', { message: 'Need at least 3 players to start' });
      return;
    }

    game.startGame(roleConfig);
    // Send to all connected sockets so host can see it too
    io.emit('game-started', {
      players: game.getPlayers(),
      phase: game.phase,
      dayNumber: game.dayNumber
    });
  });

  // Function to start next night sub-phase
  function startNightSubPhase(subPhase) {
    game.setNightSubPhase(subPhase);
    
    if (subPhase === 'mafia') {
      // Announce: "Mafia open your eyes and vote on who to kill"
      io.emit('night-announcement', {
        message: 'Mafia open your eyes and vote on who to kill',
        subPhase: 'mafia'
      });
      
      // Start music
      io.emit('night-music-start');
      
      // Send actions only to mafia
      const aliveMafia = game.getAlivePlayers().filter(p => p.role === 'mafia');
      if (aliveMafia.length > 0) {
        aliveMafia.forEach(mafia => {
          const availableTargets = game.getAlivePlayers()
            .filter(p => p.socketId !== mafia.socketId)
            .map(p => ({ id: p.socketId, name: p.name }));
          
          io.to(mafia.socketId).emit('night-action-required', {
            role: 'mafia',
            availableTargets: availableTargets,
            subPhase: 'mafia'
          });
        });
      } else {
        // No mafia alive, skip to next phase
        setTimeout(() => startNightSubPhase('nurse'), 2000);
      }
    } else if (subPhase === 'nurse') {
      // Announce: "Mafia close your eyes. Nurse open your eyes and pick someone to save"
      io.emit('night-announcement', {
        message: 'Mafia close your eyes. Nurse open your eyes and pick someone to save',
        subPhase: 'nurse'
      });
      
      // Send actions only to nurse
      const aliveNurses = game.getAlivePlayers().filter(p => p.role === 'nurse');
      if (aliveNurses.length > 0) {
        aliveNurses.forEach(nurse => {
          const availableTargets = game.getAlivePlayers()
            .map(p => ({ id: p.socketId, name: p.name }));
          
          io.to(nurse.socketId).emit('night-action-required', {
            role: 'nurse',
            availableTargets: availableTargets,
            subPhase: 'nurse'
          });
        });
      } else {
        // No nurse alive, skip to next phase
        setTimeout(() => startNightSubPhase('detective'), 2000);
      }
    } else if (subPhase === 'detective') {
      // Announce: "Nurse close your eyes. Detective open your eyes and pick someone to investigate"
      io.emit('night-announcement', {
        message: 'Nurse close your eyes. Detective open your eyes and pick someone to investigate',
        subPhase: 'detective'
      });
      
      // Send actions only to detective
      const aliveDetectives = game.getAlivePlayers().filter(p => p.role === 'detective');
      if (aliveDetectives.length > 0) {
        aliveDetectives.forEach(detective => {
          const availableTargets = game.getAlivePlayers()
            .filter(p => p.socketId !== detective.socketId)
            .map(p => ({ id: p.socketId, name: p.name }));
          
          io.to(detective.socketId).emit('night-action-required', {
            role: 'detective',
            availableTargets: availableTargets,
            subPhase: 'detective'
          });
        });
      } else {
        // No detective alive, complete night
        setTimeout(() => completeNightPhase(), 2000);
      }
    }
  }

  // Function to complete night phase
  function completeNightPhase() {
    // Stop music
    io.emit('night-music-stop');
    
    // Announce: "Everyone open your eyes"
    io.emit('night-announcement', {
      message: 'Everyone open your eyes',
      subPhase: 'complete'
    });
    
    // Wait a moment for announcement, then resolve night
    setTimeout(() => {
      const results = game.resolveNight();
      console.log('Night resolution results:', results);
      console.log('Players after night:', game.getPlayers().map(p => ({ name: p.name, alive: p.alive, role: p.role })));
      
      // Update player list after night resolution
      io.emit('lobby-update', { players: game.getPlayers() });
      
      // Generate story
      generateNightStory(results, game).then(story => {
        // Send night summary with story
        io.emit('night-summary', {
          results: results,
          story: story,
          aliveCount: game.getAlivePlayers().length
        });
        
        // Wait for host to signal that speech is complete
        let dayStarted = false;
        waitingForSpeech = true;
        
        const startDayPhase = () => {
          if (dayStarted) return;
          dayStarted = true;
          waitingForSpeech = false;
          speechCompleteHandler = null;
          
          game.startDay();
          
          // Check win conditions
          const winCheck = game.checkWinConditions();
          if (winCheck.gameOver) {
            winCheck.players = game.getPlayers().map(p => ({
              id: p.socketId,
              name: p.name,
              role: p.role,
              alive: p.alive
            }));
            winCheck.civilianGuesses = game.getCivilianGuessesHistory();
            io.emit('game-over', winCheck);
          } else {
            const lastElimination = results.killed ? 
              `${results.killed.name} was killed. ${game.getAlivePlayers().length} players remain.` :
              `${game.getAlivePlayers().length} players remain.`;
            
            io.emit('day-started', {
              phase: game.phase,
              dayNumber: game.dayNumber,
              alivePlayers: game.getAlivePlayers().map(p => ({ id: p.socketId, name: p.name })),
              lastElimination: lastElimination
            });
          }
        };
        
        speechCompleteHandler = startDayPhase;
        
        setTimeout(() => {
          if (waitingForSpeech) {
            console.log('Fallback timeout triggered (60s) - starting day phase');
            startDayPhase();
          }
        }, 60000);
      }).catch(err => {
        console.error('Error generating story:', err);
        const fallbackStory = generateFallbackStory(results);
        io.emit('night-summary', {
          results: results,
          story: fallbackStory,
          aliveCount: game.getAlivePlayers().length
        });
        
        let dayStarted = false;
        waitingForSpeech = true;
        
        const startDayPhase = () => {
          if (dayStarted) return;
          dayStarted = true;
          waitingForSpeech = false;
          speechCompleteHandler = null;
          
          game.startDay();
          const winCheck = game.checkWinConditions();
          if (winCheck.gameOver) {
            winCheck.players = game.getPlayers().map(p => ({
              id: p.socketId,
              name: p.name,
              role: p.role,
              alive: p.alive
            }));
            winCheck.civilianGuesses = game.getCivilianGuessesHistory();
            io.emit('game-over', winCheck);
          } else {
            const lastElimination = results.killed ? 
              `${results.killed.name} was killed. ${game.getAlivePlayers().length} players remain.` :
              `${game.getAlivePlayers().length} players remain.`;
            
            io.emit('day-started', {
              phase: game.phase,
              dayNumber: game.dayNumber,
              alivePlayers: game.getAlivePlayers().map(p => ({ id: p.socketId, name: p.name })),
              lastElimination: lastElimination
            });
          }
        };
        
        speechCompleteHandler = startDayPhase;
        
        setTimeout(() => {
          if (waitingForSpeech) {
            console.log('Fallback timeout triggered (fallback story) - starting day phase');
            startDayPhase();
          }
        }, 60000);
      });
    }, 2000);
  }

  // Host triggers night phase
  socket.on('trigger-night', () => {
    if (!game || game.phase !== 'day') {
      socket.emit('error', { message: 'Cannot trigger night phase' });
      return;
    }

    game.startNight();
    io.to('game').emit('night-started', {
      phase: game.phase,
      dayNumber: game.dayNumber
    });

    // Start with mafia phase
    setTimeout(() => {
      startNightSubPhase('mafia');
    }, 1000);
  });

  // Player submits night action
  socket.on('night-action', (data) => {
    if (!game) {
      socket.emit('error', { message: 'Game not found' });
      return;
    }
    
    if (game.phase !== 'night') {
      console.error(`Night action received but game phase is ${game.phase}, not 'night'`);
      socket.emit('error', { message: `Not in night phase (current phase: ${game.phase})` });
      return;
    }

    const player = game.getPlayer(socket.id);
    if (!player || !player.alive) {
      socket.emit('error', { message: 'Invalid player' });
      return;
    }

    // Mafia uses voting system (only if multiple mafia)
    if (player.role === 'mafia') {
      const aliveMafia = game.getAlivePlayers().filter(p => p.role === 'mafia');
      const multipleMafia = aliveMafia.length > 1;
      
      if (!multipleMafia) {
        // Single mafia - submit action directly
        game.submitMafiaVote(socket.id, data.targetId);
        game.finalizeMafiaVote(socket.id); // Auto-finalize for single mafia
        socket.emit('action-submitted', { success: true });
        
        // Single mafia completes immediately, move to next phase
        if (game.allNightActionsComplete()) {
          setTimeout(() => {
            startNightSubPhase('nurse');
          }, 1000);
        }
        return;
      } else if (data.vote) {
        // Multiple mafia - voting system
        game.submitMafiaVote(socket.id, data.targetId);
        // Broadcast mafia votes to all mafia members
        const mafiaVotes = game.getMafiaVotes();
        const allAgree = game.allMafiaAgreeOnTarget();
        aliveMafia.forEach(mafia => {
          io.to(mafia.socketId).emit('mafia-vote-update', {
            votes: mafiaVotes,
            allSubmitted: game.allMafiaVotesComplete(),
            allAgree: allAgree
          });
        });
        socket.emit('mafia-vote-recorded', { success: true });
      } else if (data.finalize) {
        // Mafia is finalizing their vote - only allow if all agree on same target
        if (!game.allMafiaAgreeOnTarget()) {
          socket.emit('error', { message: 'All mafia members must agree on the same target before submitting' });
          return;
        }
        
        if (game.finalizeMafiaVote(socket.id)) {
          // Broadcast updated status to all mafia
          const mafiaVotes = game.getMafiaVotes();
          const allAgree = game.allMafiaAgreeOnTarget();
          aliveMafia.forEach(mafia => {
            io.to(mafia.socketId).emit('mafia-vote-update', {
              votes: mafiaVotes,
              allSubmitted: game.allMafiaVotesComplete(),
              allAgree: allAgree
            });
          });
          socket.emit('mafia-vote-finalized', { success: true });
          
          // Check if mafia phase is complete
          if (game.allNightActionsComplete()) {
            // Move to nurse phase
            setTimeout(() => {
              startNightSubPhase('nurse');
            }, 1000);
          }
          return;
        } else {
          socket.emit('error', { message: 'You must vote before finalizing' });
        }
      }
      return;
    }

    // Civilians have no actions during night - removed
    if (player.role === 'civilian') {
      socket.emit('error', { message: 'Civilians have no actions during night' });
      return;
    }

    // Check if player's role matches current sub-phase
    const currentSubPhase = game.getNightSubPhase();
    console.log(`Night action received from ${player.name} (${player.role}), current sub-phase: ${currentSubPhase}`);
    
    if (currentSubPhase === 'mafia' && player.role !== 'mafia') {
      socket.emit('error', { message: 'Not your turn yet - waiting for mafia' });
      return;
    }
    if (currentSubPhase === 'nurse' && player.role !== 'nurse') {
      socket.emit('error', { message: 'Not your turn yet - waiting for nurse' });
      return;
    }
    if (currentSubPhase === 'detective' && player.role !== 'detective') {
      socket.emit('error', { message: 'Not your turn yet - waiting for detective' });
      return;
    }
    
    // Additional check: make sure we're actually in the right sub-phase
    if (player.role === 'nurse' && currentSubPhase !== 'nurse') {
      socket.emit('error', { message: `Nurse action received but current sub-phase is ${currentSubPhase}` });
      return;
    }
    if (player.role === 'detective' && currentSubPhase !== 'detective') {
      socket.emit('error', { message: `Detective action received but current sub-phase is ${currentSubPhase}` });
      return;
    }

    // Non-mafia roles submit actions normally
    game.submitNightAction(socket.id, data.action, data.targetId);
    socket.emit('action-submitted', { success: true });

    // If detective, immediately show them the investigation result
    if (player.role === 'detective' && data.targetId) {
      const target = game.getPlayer(data.targetId);
      if (target) {
        const isMafia = target.role === 'mafia';
        socket.emit('detective-result', {
          targetName: target.name,
          isMafia: isMafia,
          message: `You investigated ${target.name}. They are ${isMafia ? '🔴 Mafia' : '🟢 Not Mafia'}.`
        });
      }
    }

    // Check if current sub-phase is complete
    if (game.allNightActionsComplete()) {
      const currentSubPhase = game.getNightSubPhase();
      
      if (currentSubPhase === 'nurse') {
        // Move to detective phase
        setTimeout(() => {
          startNightSubPhase('detective');
        }, 1000);
      } else if (currentSubPhase === 'detective') {
        // Complete night phase - wait 10 seconds to give detective time to read results
        setTimeout(() => {
          completeNightPhase();
        }, 10000); // 10 second delay for detective to read results
      }
    }
  });

  // Host signals that speech is complete
  socket.on('speech-complete', () => {
    console.log('Received speech-complete signal', { waitingForSpeech, hasHandler: !!speechCompleteHandler });
    if (waitingForSpeech && speechCompleteHandler) {
      console.log('Calling speechCompleteHandler');
      speechCompleteHandler();
      speechCompleteHandler = null;
      waitingForSpeech = false;
    } else {
      console.log('Speech complete signal received but not waiting or no handler');
    }
  });

  // Player votes during day
  socket.on('vote', (data) => {
    if (!game || game.phase !== 'day') {
      socket.emit('error', { message: 'Not in day phase' });
      return;
    }

    const player = game.getPlayer(socket.id);
    if (!player || !player.alive) {
      socket.emit('error', { message: 'Invalid player' });
      return;
    }

    const voteResult = game.submitVote(socket.id, data.targetId);
    if (!voteResult) {
      socket.emit('error', { message: 'Failed to submit vote' });
      return;
    }
    
    // Send to all connected sockets so host can see updates
    io.emit('vote-update', {
      votes: game.getVoteCounts(),
      voters: game.getVoters()
    });
  });

  // Host ends voting
  socket.on('end-vote', () => {
    if (!game || game.phase !== 'day') {
      socket.emit('error', { message: 'Cannot end vote' });
      return;
    }

    const result = game.resolveVote();
    console.log('Vote resolution result:', result);
    
    // Send to all connected sockets so host can see results
    io.emit('vote-results', result);
    
    // Also send updated player list
    io.emit('lobby-update', { players: game.getPlayers() });

    if (result.eliminated) {
      // Check win conditions after elimination
      // Note: Civilian guesses removed, so no need to save them
      
      const winCheck = game.checkWinConditions();
      if (winCheck.gameOver) {
        // Include all players with their roles
        winCheck.players = game.getPlayers().map(p => ({
          id: p.socketId,
          name: p.name,
          role: p.role,
          alive: p.alive
        }));
        // Include civilian guesses history
        winCheck.civilianGuesses = game.getCivilianGuessesHistory();
        console.log('Game over - sending civilian guesses:', winCheck.civilianGuesses);
        io.emit('game-over', winCheck);
      } else {
        // Send day summary
        const aliveCount = game.getAlivePlayers().length;
        const mafiaText = result.eliminated.role === 'mafia' ? 'the mafia' : 'not the mafia';
        io.emit('day-summary', {
          eliminated: result.eliminated,
          message: `${result.eliminated.name} was eliminated and they were ${mafiaText}. ${aliveCount} players remain.`,
          aliveCount: aliveCount
        });

        // Wait 10 seconds before starting night phase
        setTimeout(() => {
          // Go to night phase
          game.startNight();
          io.emit('night-started', {
            phase: game.phase,
            dayNumber: game.dayNumber
          });

          // Start with mafia phase (sequential)
          setTimeout(() => {
            startNightSubPhase('mafia');
          }, 1000);
        }, 10000);
      }
    } else {
      // No one was eliminated (tie or no votes), go to night anyway
      const aliveCount = game.getAlivePlayers().length;
      const message = result.message || `No one was eliminated. ${aliveCount} players remain.`;
      io.emit('day-summary', {
        eliminated: null,
        message: message,
        aliveCount: aliveCount
      });

      // Wait 3 seconds before starting night phase
      setTimeout(() => {
        game.startNight();
        io.emit('night-started', {
          phase: game.phase,
          dayNumber: game.dayNumber
        });

        // Start with mafia phase (sequential)
        setTimeout(() => {
          startNightSubPhase('mafia');
        }, 1000);
      }, 3000);
    }
  });

  // Host starts a new game (resets everything)
  socket.on('new-game', () => {
    if (!game) {
      socket.emit('error', { message: 'No game to reset' });
      return;
    }

    // Reset game state but keep players
    const existingPlayers = game.players.map(p => ({ socketId: p.socketId, name: p.name }));
    game = new Game();
    
    // Re-add all existing players (without roles)
    existingPlayers.forEach(player => {
      game.addPlayer(player.socketId, player.name);
    });
    
    // Notify all players that game has been reset
    io.emit('game-reset', {
      message: 'The host has started a new game. Returning to lobby...'
    });
    
    // Send updated lobby state
    io.emit('lobby-update', { players: game.getPlayers() });
    
    console.log('Game reset - all players returned to lobby');
  });

  // Get current game state
  socket.on('get-game-state', () => {
    if (!game) {
      socket.emit('game-state', { phase: 'lobby', players: [] });
      return;
    }

    const player = game.getPlayer(socket.id);
    // Default to alive: true if player not found (they might not have joined yet)
    // Only set alive: false if player exists and is actually dead
    socket.emit('game-state', {
      phase: game.phase,
      dayNumber: game.dayNumber,
      players: game.getPlayers(),
      myRole: player ? player.role : null,
      alive: player ? player.alive : (game.phase === 'lobby' ? true : undefined),
      votes: game.phase === 'day' ? game.getVoteCounts() : null,
      voters: game.phase === 'day' ? game.getVoters() : null
    });
  });

  // Disconnect handling
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    if (game) {
      const player = game.getPlayer(socket.id);
      if (player) {
        // Only remove player if game is in lobby phase
        // During the game, keep the player so they can reconnect
        if (game.phase === 'lobby') {
          game.removePlayer(socket.id);
          // Send to all connected sockets so host can see updates
          io.emit('lobby-update', { players: game.getPlayers() });
        } else {
          // During game, just clear the socket ID but keep the player
          // They can reconnect with their name
          console.log(`Player ${player.name} disconnected but will remain in game (can reconnect)`);
          // Don't remove the player - they can reconnect
        }
      }
    }
  });
});

// Initialize Ollama client
let ollama;
try {
  ollama = new Ollama({ host: 'http://localhost:11434' });
} catch (error) {
  console.warn('Ollama not available, will use fallback stories');
  ollama = null;
}

// Generate night story with selected service (Ollama or OpenAI)
async function generateNightStory(results, game) {
  let prompt = `Write a brief, funny story (2-3 sentences) about what happened during the night in a game of Mafia. `;
  
  if (results.killed) {
    prompt += `${results.killed.name} was killed by the mafia.`;
  } else if (results.protected) {
    prompt += `${results.protected.name} was targeted by the mafia but was saved by the nurse. `;
  } else {
    prompt += `The night passed peacefully with no deaths. `;
  }
  
  prompt += `Make it comedic and dramatic. Keep it concise and atmospheric.`;
  
  if (storyService === 'openai') {
    return generateStoryWithOpenAI(prompt, results);
  } else {
    return generateStoryWithOllama(prompt, results);
  }
}

// Generate story with Ollama
async function generateStoryWithOllama(prompt, results) {
  if (!ollama) {
    return generateFallbackStory(results);
  }
  
  try {
    const response = await ollama.generate({
      model: 'llama3.2',
      prompt: prompt,
      stream: false
    });
    
    // Extract the generated text from the response
    const story = response?.response?.trim() || response?.text?.trim() || response?.trim() || generateFallbackStory(results);
    console.log('Ollama Prompt:', prompt);
    console.log('Ollama Story:', story);
    return story;
  } catch (error) {
    console.error('Ollama error:', error);
    // Return fallback if Ollama fails
    return generateFallbackStory(results);
  }
}

// Generate story with OpenAI
async function generateStoryWithOpenAI(prompt, results) {
  const openaiApiKey = process.env.OPENAI_API_KEY;
  
  if (!openaiApiKey) {
    console.warn('OpenAI API key not found. Using fallback story.');
    console.warn('Make sure OPENAI_API_KEY is set in your .env file or environment variables.');
    return generateFallbackStory(results);
  }
  
  console.log('Using OpenAI API (key found, length:', openaiApiKey.length, 'characters)');
  
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${openaiApiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-3.5-turbo',
        messages: [
          {
            role: 'user',
            content: prompt
          }
        ],
        max_tokens: 150,
        temperature: 0.8
      })
    });
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('OpenAI API error:', response.status, errorData);
      return generateFallbackStory(results);
    }
    
    const data = await response.json();
    const story = data.choices?.[0]?.message?.content?.trim() || generateFallbackStory(results);
    console.log('OpenAI Prompt:', prompt);
    console.log('OpenAI Story:', story);
    return story;
  } catch (error) {
    console.error('OpenAI error:', error);
    // Return fallback if OpenAI fails
    return generateFallbackStory(results);
  }
}

// Fallback story generator if Ollama is unavailable
function generateFallbackStory(results) {
  if (results.killed) {
    return `The shadows of the night grew long as the mafia struck. ${results.killed.name} was found lifeless at dawn, their role as ${results.killed.role} revealed. The town mourns another loss.`;
  } else if (results.protected) {
    return `In the dead of night, the mafia attempted to strike, but the nurse's watchful eye saved ${results.protected.name} from certain doom. The morning brings relief, but the threat remains.`;
  } else {
    return `The night passed in uneasy silence. No blood was spilled, but the tension in the air is palpable. The town awakens, wondering who among them hides a dark secret.`;
  }
}

server.listen(PORT, () => {
  const localIP = getLocalIP();
  console.log(`\n🎮 Mafia Game Server running!`);
  console.log(`📱 Players: http://${localIP}:${PORT}`);
  console.log(`🖥️  Host: http://${localIP}:${PORT}/host`);
  console.log(`\n`);
});

