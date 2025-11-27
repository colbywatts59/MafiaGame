const socket = io({
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  reconnectionAttempts: Infinity
});

// Handle reconnection
socket.on('connect', () => {
  console.log('Connected to server');
  
  // If we have a saved name, try to reconnect
  const savedName = getSavedPlayerName();
  if (savedName) {
    // Small delay to ensure server is ready
    setTimeout(() => {
      console.log('Reconnecting with saved name:', savedName);
      socket.emit('join-lobby', savedName);
    }, 500);
  }
});

socket.on('disconnect', () => {
  console.log('Disconnected from server');
  // Show reconnecting message
  if (gameSection.style.display !== 'none') {
    const reconnectingMsg = document.createElement('div');
    reconnectingMsg.id = 'reconnecting-message';
    reconnectingMsg.style.cssText = 'position: fixed; top: 0; left: 0; right: 0; background: #ffc107; color: #000; padding: 10px; text-align: center; z-index: 10000; font-weight: 600;';
    reconnectingMsg.textContent = 'Connection lost. Reconnecting...';
    document.body.appendChild(reconnectingMsg);
  }
});

socket.on('reconnect', () => {
  console.log('Reconnected to server');
  // Remove reconnecting message
  const reconnectingMsg = document.getElementById('reconnecting-message');
  if (reconnectingMsg) {
    reconnectingMsg.remove();
  }
  
  // Try to reconnect with saved name (always try if we have a saved name)
  const savedName = getSavedPlayerName();
  if (savedName) {
    console.log('Reconnecting with saved name:', savedName);
    // Small delay to ensure server is ready
    setTimeout(() => {
      socket.emit('join-lobby', savedName);
    }, 300);
  }
});

let gameState = {
  phase: 'lobby',
  myRole: null,
  myName: null,
  alive: true,
  players: [],
  dayNumber: 0,
  lastElimination: null
};

let hasJoined = false;

// DOM elements
const joinSection = document.getElementById('join-section');
const lobbyWaitSection = document.getElementById('lobby-wait-section');
const gameSection = document.getElementById('game-section');
const playerNameInput = document.getElementById('player-name');
const joinBtn = document.getElementById('join-btn');
const joinStatus = document.getElementById('join-status');
const lobbyPlayers = document.getElementById('lobby-players');
const phaseTitle = document.getElementById('phase-title');
const myRoleBadge = document.getElementById('my-role');
const dayPhase = document.getElementById('day-phase');
const nightPhase = document.getElementById('night-phase');
const alivePlayersList = document.getElementById('alive-players-list');
const voteTargets = document.getElementById('vote-targets');
const voteDisplay = document.getElementById('vote-display');
const nightActionSection = document.getElementById('night-action-section');
const summarySection = document.getElementById('summary-section');
const deadSection = document.getElementById('dead-section');
const deadRoleInfo = document.getElementById('dead-role-info');
const summaryTitle = document.getElementById('summary-title');
const summaryMessage = document.getElementById('summary-message');
const summaryDetails = document.getElementById('summary-details');
const resultsSection = document.getElementById('results-section');
const resultsContent = document.getElementById('results-content');
const gameOverSection = document.getElementById('game-over-section');
const winnerMessage = document.getElementById('winner-message');
const finalRoles = document.getElementById('final-roles');

// Store player name in localStorage for reconnection
function savePlayerName(name) {
  try {
    localStorage.setItem('mafiaPlayerName', name);
  } catch (e) {
    console.warn('Could not save player name to localStorage:', e);
  }
}

function getSavedPlayerName() {
  try {
    return localStorage.getItem('mafiaPlayerName');
  } catch (e) {
    return null;
  }
}

// Restore player name if available and auto-reconnect if game is in progress
window.addEventListener('DOMContentLoaded', () => {
  const savedName = getSavedPlayerName();
  if (savedName) {
    playerNameInput.value = savedName;
    // Mark as joined so we can auto-reconnect
    hasJoined = true;
  }
});

// Join game
joinBtn.addEventListener('click', () => {
  const name = playerNameInput.value.trim();
  if (!name) {
    joinStatus.textContent = 'Please enter your name';
    joinStatus.className = 'status-message error';
    return;
  }
  
  // Save name for reconnection
  savePlayerName(name);
  
  socket.emit('join-lobby', name);
  joinBtn.disabled = true;
  joinStatus.textContent = 'Joining...';
  joinStatus.className = 'status-message';
});

playerNameInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    joinBtn.click();
  }
});

// Socket events
socket.on('joined-lobby', (data) => {
  hasJoined = true;
  gameState.myName = data.playerName; // Store player name
  
  if (data.reconnected) {
    // If reconnected, we might already be in the game, so don't show lobby
    if (gameState.phase === 'lobby') {
      joinSection.style.display = 'none';
      lobbyWaitSection.style.display = 'block';
      joinStatus.textContent = 'Reconnected! Waiting for host to start game...';
      joinStatus.className = 'status-message success';
      updateLobbyPlayers();
    } else {
      // Game has started, the game-started event will handle the UI
      joinSection.style.display = 'none';
      lobbyWaitSection.style.display = 'none';
    }
  } else {
    joinSection.style.display = 'none';
    lobbyWaitSection.style.display = 'block';
    joinStatus.textContent = 'Joined! Waiting for host to start game...';
    joinStatus.className = 'status-message success';
    updateLobbyPlayers();
  }
});

socket.on('lobby-update', (data) => {
  gameState.players = data.players;
  updateLobbyPlayers();
});

socket.on('game-reset', (data) => {
  // Reset game state
  gameState.phase = 'lobby';
  gameState.myRole = null;
  gameState.alive = true;
  gameState.dayNumber = 0;
  gameState.lastElimination = null;
  hasJoined = true; // Keep joined status so they can reconnect
  
  // Hide all game sections
  gameSection.style.display = 'none';
  dayPhase.style.display = 'none';
  nightPhase.style.display = 'none';
  summarySection.style.display = 'none';
  resultsSection.style.display = 'none';
  deadSection.style.display = 'none';
  gameOverSection.style.display = 'none';
  
  // Show lobby wait section
  joinSection.style.display = 'none';
  lobbyWaitSection.style.display = 'block';
  
  // Update status message
  joinStatus.textContent = data.message || 'Game reset. Waiting for host to start new game...';
  joinStatus.className = 'status-message';
  
  // Update lobby players
  updateLobbyPlayers();
});

socket.on('game-started', (data) => {
  gameState.phase = data.phase;
  gameState.players = data.players;
  gameState.dayNumber = data.dayNumber;
  
  // Find this player's role - check both id and socketId properties
  const myPlayer = data.players.find(p => p.id === socket.id || p.socketId === socket.id);
  if (myPlayer) {
    gameState.myRole = myPlayer.role;
    gameState.myName = myPlayer.name; // Store player name
    gameState.alive = myPlayer.alive !== undefined ? myPlayer.alive : true;
    console.log('Game started - Player found:', { name: myPlayer.name, role: myPlayer.role, alive: myPlayer.alive, socketId: socket.id });
  } else {
    console.error('Player not found in game-started event!', { socketId: socket.id, players: data.players });
    // Default to alive if player not found (shouldn't happen)
    gameState.alive = true;
    // Try to get name from saved name if available
    if (!gameState.myName) {
      gameState.myName = getSavedPlayerName();
    }
  }
  
  lobbyWaitSection.style.display = 'none';
  gameSection.style.display = 'block';
  
  // If player is already dead, show dead screen
  if (!gameState.alive) {
    console.log('Player is dead, showing dead screen');
    showDeadScreen();
    return;
  }
  
  // Show day phase
  dayPhase.style.display = 'block';
  nightPhase.style.display = 'none';
  resultsSection.style.display = 'none';
  deadSection.style.display = 'none';
  
  updateGameDisplay();
  updateAlivePlayers();
  updateVoteTargets();
});

socket.on('game-state', (data) => {
  gameState.phase = data.phase;
  gameState.myRole = data.myRole;
  gameState.alive = data.alive !== undefined ? data.alive : true;
  gameState.players = data.players;
  gameState.dayNumber = data.dayNumber;
  
  if (data.phase === 'lobby') {
    // Only show lobby-wait if player has already joined
    if (hasJoined) {
      joinSection.style.display = 'none';
      lobbyWaitSection.style.display = 'block';
      updateLobbyPlayers();
    } else {
      // Show join section if player hasn't joined yet
      joinSection.style.display = 'block';
      lobbyWaitSection.style.display = 'none';
    }
  } else {
    // Game has started
    joinSection.style.display = 'none';
    lobbyWaitSection.style.display = 'none';
    gameSection.style.display = 'block';
    
    // If player is dead, show dead screen
    if (!gameState.alive) {
      showDeadScreen();
      return;
    }
    
    updateGameDisplay();
    
    if (data.votes) {
      displayVotes(data.votes, data.voters);
    }
  }
});

socket.on('day-started', (data) => {
  gameState.phase = 'day';
  gameState.dayNumber = data.dayNumber;
  myVote = null; // Reset vote when new day starts
  
  // Update players list if provided
  if (data.alivePlayers) {
    // Update alive status for players
    data.alivePlayers.forEach(alivePlayer => {
      const player = gameState.players.find(p => (p.socketId === alivePlayer.id || p.id === alivePlayer.id));
      if (player) {
        player.alive = true;
      }
    });
    // Mark players not in alivePlayers as dead
    gameState.players.forEach(player => {
      const isAlive = data.alivePlayers.some(ap => (ap.id === player.socketId || ap.id === player.id));
      if (!isAlive) {
        player.alive = false;
      }
    });
    
    // Check if current player is alive
    const currentPlayer = gameState.players.find(p => p.socketId === socket.id);
    if (currentPlayer) {
      gameState.alive = currentPlayer.alive;
    } else {
      // Check if we're in the alive players list
      const isAlive = data.alivePlayers.some(ap => ap.id === socket.id);
      gameState.alive = isAlive;
    }
  }
  
  // If player is dead, show dead screen
  if (!gameState.alive) {
    showDeadScreen();
    return;
  }
  
  dayPhase.style.display = 'block';
  nightPhase.style.display = 'none';
  resultsSection.style.display = 'none';
  summarySection.style.display = 'none';
  deadSection.style.display = 'none';
  
  // Show last elimination banner if provided
  const daySummaryBanner = document.getElementById('day-summary-banner');
  if (daySummaryBanner) {
    if (data.lastElimination) {
      gameState.lastElimination = data.lastElimination;
      daySummaryBanner.textContent = data.lastElimination;
      daySummaryBanner.style.display = 'block';
    } else if (gameState.lastElimination) {
      // Keep previous elimination message if no new one provided
      daySummaryBanner.textContent = gameState.lastElimination;
      daySummaryBanner.style.display = 'block';
    } else {
      daySummaryBanner.style.display = 'none';
    }
  }
  
  updateGameDisplay();
  updateAlivePlayers();
  updateVoteTargets();
  voteDisplay.innerHTML = '';
  
  // Destroy chart if it exists
  if (playerVoteChart) {
    playerVoteChart.destroy();
    playerVoteChart = null;
  }
});

socket.on('day-summary', (data) => {
  // Check if this player was eliminated
  if (data.eliminated) {
    const eliminatedId = data.eliminated.id;
    if (eliminatedId === socket.id || gameState.players.find(p => (p.socketId === eliminatedId || p.id === eliminatedId) && p.socketId === socket.id)) {
      gameState.alive = false;
      showDeadScreen();
      return;
    }
  }
  
  // If player is dead, don't show summary
  if (!gameState.alive) {
    showDeadScreen();
    return;
  }
  
  // Show summary screen
  summarySection.style.display = 'block';
  summaryTitle.textContent = 'Day Summary';
  summaryMessage.textContent = data.message;
  summaryDetails.innerHTML = '';
  
  // Hide other sections
  dayPhase.style.display = 'none';
  nightPhase.style.display = 'none';
  resultsSection.style.display = 'none';
  deadSection.style.display = 'none';
  
  // Store last elimination for banner display
  gameState.lastElimination = data.message;
});

socket.on('night-started', (data) => {
  // Hide summary when night starts
  summarySection.style.display = 'none';
  
  gameState.phase = 'night';
  gameState.dayNumber = data.dayNumber;
  gameState.nightSubPhase = null;
  
  dayPhase.style.display = 'none';
  nightPhase.style.display = 'block';
  resultsSection.style.display = 'none';
  
  // Show blank screen initially (will be updated when action is required)
  nightActionSection.innerHTML = '<div class="blank-screen"><p>Close your eyes and wait...</p></div>';
  
  // Clear any previous detective results
  const detectiveResult = nightActionSection.querySelector('.detective-result-message');
  if (detectiveResult) {
    detectiveResult.remove();
  }
  
  updateGameDisplay();
});

socket.on('night-announcement', (data) => {
  // Store current sub-phase
  gameState.nightSubPhase = data.subPhase;
  
  // Speak the announcement
  speakText(data.message);
  
  // If not the active role, show blank screen
  if (data.subPhase === 'mafia' && gameState.myRole !== 'mafia') {
    nightActionSection.innerHTML = '<div class="blank-screen"><p>Close your eyes and wait...</p></div>';
  } else if (data.subPhase === 'nurse' && gameState.myRole !== 'nurse') {
    nightActionSection.innerHTML = '<div class="blank-screen"><p>Close your eyes and wait...</p></div>';
  } else if (data.subPhase === 'detective' && gameState.myRole !== 'detective') {
    nightActionSection.innerHTML = '<div class="blank-screen"><p>Close your eyes and wait...</p></div>';
  } else if (data.subPhase === 'complete') {
    // Everyone opens eyes - show blank until story
    nightActionSection.innerHTML = '<div class="blank-screen"><p>Everyone open your eyes...</p></div>';
  }
});

socket.on('night-music-start', () => {
  // Start playing night music
  const music = document.getElementById('night-music');
  if (music) {
    music.play().catch(err => {
      console.warn('Could not play music:', err);
    });
  }
});

socket.on('night-music-stop', () => {
  // Stop playing night music
  const music = document.getElementById('night-music');
  if (music) {
    music.pause();
    music.currentTime = 0;
  }
});

socket.on('night-action-required', (data) => {
  // Only show action if it's for this player's role and current sub-phase
  if (data.role === gameState.myRole && data.subPhase === gameState.nightSubPhase) {
    showNightAction(data.role, data.availableTargets);
  } else {
    // Show blank screen
    nightActionSection.innerHTML = '<div class="blank-screen"><p>Close your eyes and wait...</p></div>';
  }
});

socket.on('action-submitted', (data) => {
  // Only show generic message if not detective (detective gets their own result)
  if (gameState.myRole !== 'detective' && gameState.myRole !== 'mafia') {
    nightActionSection.innerHTML = '<p class="status-message success">Action submitted! Waiting for other players...</p>';
  }
});

socket.on('civilian-guess-submitted', (data) => {
  console.log('Civilian guess submitted:', data);
  // The UI already shows a success message in the poll interface
});

socket.on('mafia-vote-recorded', (data) => {
  // Enable submit button after voting
  const submitBtn = document.getElementById('mafia-submit-btn');
  if (submitBtn) {
    submitBtn.disabled = false;
  }
});

socket.on('mafia-vote-finalized', (data) => {
  const statusMsg = document.getElementById('mafia-vote-status');
  if (statusMsg) {
    statusMsg.textContent = 'Your vote has been submitted! Waiting for other mafia members...';
    statusMsg.className = 'status-message success';
  }
});

socket.on('mafia-vote-update', (data) => {
  // Update vote indicators for all mafia members
  const targetsList = document.getElementById('mafia-targets-list');
  if (!targetsList) return;
  
  // Clear all vote indicators
  targetsList.querySelectorAll('.vote-markers').forEach(marker => {
    marker.innerHTML = '';
  });
  
  // Clear all checkmarks
  targetsList.querySelectorAll('.vote-checkmark').forEach(check => {
    check.remove();
  });
  
  // Update vote indicators
  Object.entries(data.votes).forEach(([targetId, voteData]) => {
    // Find row by iterating (more reliable than querySelector with data attributes)
    let row = null;
    targetsList.querySelectorAll('.mafia-vote-row').forEach(r => {
      if (r.dataset.targetId === targetId) {
        row = r;
      }
    });
    
    if (row) {
      const marker = row.querySelector('.vote-markers');
      if (marker) {
        // Show pending votes (voted but not finalized)
        if (voteData.pending && voteData.pending.length > 0) {
          voteData.pending.forEach(voter => {
            const span = document.createElement('span');
            span.className = 'vote-marker vote-marker-pending';
            span.textContent = `${voter.name} (voting)`;
            span.title = `${voter.name} is voting for this target`;
            marker.appendChild(span);
          });
        }
        
        // Show submitted votes (finalized)
        if (voteData.submitted && voteData.submitted.length > 0) {
          voteData.submitted.forEach(voter => {
            const span = document.createElement('span');
            span.className = 'vote-marker vote-marker-submitted';
            span.textContent = voter.name;
            span.title = `${voter.name} voted for this target`;
            marker.appendChild(span);
          });
          
          // Add checkmark for finalized votes
          const checkmark = document.createElement('span');
          checkmark.className = 'vote-checkmark';
          checkmark.textContent = '✓';
          checkmark.title = 'Vote finalized';
          row.appendChild(checkmark);
        }
      }
    }
  });
  
  // Update submit button - only enable if all agree on same target
  const submitBtn = document.getElementById('mafia-submit-btn');
  const allAgree = data.allAgree || false;
  if (submitBtn) {
    if (allAgree && myMafiaVote) {
      submitBtn.disabled = false;
    } else {
      submitBtn.disabled = true;
    }
  }
  
  // Update status message
  const statusMsg = document.getElementById('mafia-vote-status');
  if (statusMsg) {
    if (data.allSubmitted) {
      statusMsg.textContent = 'All mafia members have voted! Waiting for night to end...';
      statusMsg.className = 'status-message success';
    } else if (!allAgree) {
      const aliveMafia = gameState.players.filter(p => p.alive && p.role === 'mafia');
      const totalMafia = aliveMafia.length;
      const submittedCount = Object.keys(data.votes).reduce((count, targetId) => {
        return count + (data.votes[targetId].submitted ? data.votes[targetId].submitted.length : 0);
      }, 0);
      statusMsg.textContent = `All mafia members must agree on the same target${submittedCount > 0 ? ' (votes reset)' : ''} (${totalMafia} mafia members)`;
      statusMsg.className = 'status-message';
    } else {
      const submittedCount = Object.keys(data.votes).reduce((count, targetId) => {
        return count + (data.votes[targetId].submitted ? data.votes[targetId].submitted.length : 0);
      }, 0);
      const pendingCount = Object.keys(data.votes).reduce((count, targetId) => {
        return count + (data.votes[targetId].pending ? data.votes[targetId].pending.length : 0);
      }, 0);
      statusMsg.textContent = `All mafia agree! Ready to submit (${submittedCount} submitted${pendingCount > 0 ? `, ${pendingCount} pending` : ''})`;
      statusMsg.className = 'status-message';
    }
  }
});

socket.on('detective-result', (data) => {
  // Show detective result immediately and keep it visible
  const resultDiv = document.createElement('div');
  resultDiv.className = 'detective-result-message';
  resultDiv.innerHTML = `
    <h4>🔍 Investigation Result</h4>
    <p class="investigation-result">${data.message}</p>
    <p class="investigation-note">This result will remain visible until night ends.</p>
  `;
  
  // Clear previous content but keep the result
  const existingResult = nightActionSection.querySelector('.detective-result-message');
  if (existingResult) {
    existingResult.remove();
  }
  
  nightActionSection.appendChild(resultDiv);
});

socket.on('night-results', (data) => {
  // Just hide night phase, summary will come next
  nightPhase.style.display = 'none';
});

socket.on('night-summary', (data) => {
  // Show night summary using the summary screen
  summarySection.style.display = 'block';
  summaryTitle.textContent = 'Night Summary';
  summaryMessage.innerHTML = `<p>${data.story}</p>`;
  
  let details = '';
  if (data.results.killed) {
    details += `<p><strong>${data.results.killed.name}</strong> was killed. They were a <strong>${data.results.killed.role}</strong>.</p>`;
  } else if (data.results.protected) {
    details += `<p><strong>${data.results.protected.name}</strong> was protected by the nurse.</p>`;
  } else {
    details += `<p>No one was killed during the night.</p>`;
  }
  details += `<p><strong>${data.aliveCount} players remain.</strong></p>`;
  
  summaryDetails.innerHTML = details;
  
  // Hide other sections
  nightPhase.style.display = 'none';
  resultsSection.style.display = 'none';
  dayPhase.style.display = 'none';
  
  // Update game state with killed player
  if (data.results.killed) {
    const player = gameState.players.find(p => (p.socketId === data.results.killed.id || p.id === data.results.killed.id));
    if (player) {
      player.alive = false;
      updateGameDisplay();
    }
    
    // Check if this player was killed
    const killedPlayerId = data.results.killed.id;
    const currentPlayer = gameState.players.find(p => p.socketId === socket.id);
    if (killedPlayerId === socket.id || (currentPlayer && (currentPlayer.socketId === killedPlayerId || currentPlayer.id === killedPlayerId))) {
      gameState.alive = false;
      showDeadScreen();
    }
  }
  
  // Text-to-speech only on host, not on players
  //readStory(data.story);
});

// Text-to-speech function
function readStory(text) {
  // Check if browser supports speech synthesis
  if ('speechSynthesis' in window) {
    // Cancel any ongoing speech
    window.speechSynthesis.cancel();
    
    // Create speech utterance
    const utterance = new SpeechSynthesisUtterance(text);
    
    // Configure voice settings
    utterance.rate = 0.9; // Slightly slower for dramatic effect
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    
    // Try to use a more natural voice if available
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find(voice => 
      voice.name.includes('Female') || voice.name.includes('Samantha') || voice.name.includes('Karen')
    ) || voices.find(voice => voice.lang.startsWith('en'));
    
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }
    
    // When speech ends, log completion (day will start automatically via server timing)
    utterance.onend = () => {
      console.log('Story reading completed - waiting for day phase to start');
    };
    
    utterance.onerror = (error) => {
      console.error('Speech synthesis error:', error);
    };
    
    // Start speaking
    window.speechSynthesis.speak(utterance);
  } else {
    console.warn('Speech synthesis not supported in this browser');
  }
}

// Load voices when available (some browsers need this)
if ('speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    // Voices loaded
  };
}

socket.on('vote-update', (data) => {
  displayVotes(data.votes, data.voters);
});

socket.on('vote-results', (data) => {
  displayVoteResults(data);
});

socket.on('game-over', (data) => {
  // Hide all other sections
  dayPhase.style.display = 'none';
  nightPhase.style.display = 'none';
  summarySection.style.display = 'none';
  resultsSection.style.display = 'none';
  deadSection.style.display = 'none';
  lobbyWaitSection.style.display = 'none';
  joinSection.style.display = 'none';
  
  // Show game over section
  gameOverSection.style.display = 'block';
  winnerMessage.textContent = data.message;
  
  // Show all players' roles
  showFinalRoles(data.players || gameState.players, data.civilianGuesses || []);
});

socket.on('tts-service-updated', (data) => {
  // Update TTS service preference from host
  // If ElevenLabs is selected but not available, fall back to browser
  const service = data.service === 'elevenlabs' && !data.available ? 'browser' : data.service;
  localStorage.setItem('ttsService', service);
  console.log('TTS service updated to:', service, data.available ? '(ElevenLabs available)' : '(Browser fallback)');
});

socket.on('error', (data) => {
  console.error('Socket error:', data.message);
  
  // If error is about game already started, try to reconnect with saved name
  if (data.message && data.message.includes('Game has already started')) {
    const savedName = getSavedPlayerName();
    if (savedName) {
      console.log('Game started error - attempting reconnection with saved name:', savedName);
      // Try again after a short delay
      setTimeout(() => {
        socket.emit('join-lobby', savedName);
      }, 1000);
      return;
    }
  }
  
  if (joinSection.style.display !== 'none') {
    joinStatus.textContent = 'Error: ' + data.message;
    joinStatus.className = 'status-message error';
    joinBtn.disabled = false;
  } else {
    // Show error in game interface
    alert('Error: ' + data.message);
  }
});

// Functions
function updateLobbyPlayers() {
  lobbyPlayers.innerHTML = '<h3>Players in lobby:</h3>';
  gameState.players.forEach(player => {
    const div = document.createElement('div');
    div.className = 'player-item';
    div.textContent = player.name;
    lobbyPlayers.appendChild(div);
  });
}

function updateGameDisplay() {
  phaseTitle.textContent = `Day ${gameState.dayNumber}`;
  
  if (gameState.myRole) {
    if (gameState.myName) {
      myRoleBadge.textContent = `${gameState.myName}: ${gameState.myRole}`;
    } else {
      myRoleBadge.textContent = `Your Role: ${gameState.myRole}`;
    }
    myRoleBadge.className = `role-badge-large role-${gameState.myRole}`;
  }
  
  if (!gameState.alive) {
    const deadMsg = document.createElement('div');
    deadMsg.className = 'dead-message';
    deadMsg.textContent = '💀 You are dead. You can observe but not participate.';
    if (!document.querySelector('.dead-message')) {
      gameSection.insertBefore(deadMsg, gameSection.firstChild);
    }
  }
}

function updateAlivePlayers() {
  const alive = gameState.players.filter(p => p.alive);
  alivePlayersList.innerHTML = '<h4>Alive Players:</h4>';
  
  alive.forEach(player => {
    const div = document.createElement('div');
    div.className = 'player-item';
    div.textContent = player.name;
    alivePlayersList.appendChild(div);
  });
}

let myVote = null; // Track who the player voted for

// Show dead screen
function showDeadScreen() {
  // Hide all game sections
  dayPhase.style.display = 'none';
  nightPhase.style.display = 'none';
  summarySection.style.display = 'none';
  resultsSection.style.display = 'none';
  
  // Show dead section
  deadSection.style.display = 'block';
  
  // Show role info if available
  if (gameState.myRole) {
    deadRoleInfo.innerHTML = `<p><strong>Your role was:</strong> <span class="role-badge role-${gameState.myRole}">${gameState.myRole}</span></p>`;
  } else {
    deadRoleInfo.innerHTML = '';
  }
}

function updateVoteTargets() {
  if (!gameState.alive) {
    voteTargets.innerHTML = '<p>You are dead and cannot vote.</p>';
    return;
  }
  
  // Get current socket ID for comparison
  const mySocketId = socket.id;
  const alive = gameState.players.filter(p => {
    if (!p.alive) return false;
    const playerSocketId = p.socketId || p.id;
    return playerSocketId !== mySocketId;
  });
  
  if (alive.length === 0) {
    voteTargets.innerHTML = '<p>No one to vote for.</p>';
    return;
  }
  
  voteTargets.innerHTML = '';
  
  // Show current vote if any
  if (myVote) {
    const currentVoteDiv = document.createElement('div');
    currentVoteDiv.className = 'current-vote';
    const votedPlayer = gameState.players.find(p => {
      const playerSocketId = p.socketId || p.id;
      return playerSocketId === myVote;
    });
    currentVoteDiv.innerHTML = `<p><strong>Your vote:</strong> ${votedPlayer ? votedPlayer.name : 'Unknown'}</p>`;
    voteTargets.appendChild(currentVoteDiv);
  }
  
  alive.forEach(player => {
    const btn = document.createElement('button');
    btn.className = 'btn btn-vote';
    const playerId = player.socketId || player.id;
    btn.textContent = `Vote: ${player.name}`;
    if (myVote === playerId) {
      btn.classList.add('voted');
      btn.disabled = true;
    }
    btn.addEventListener('click', () => {
      // Prevent voting if dead
      if (!gameState.alive) {
        return;
      }
      console.log('Voting for:', playerId, 'Player:', player, 'My socket:', mySocketId);
      socket.emit('vote', { targetId: playerId });
      myVote = playerId;
      voteTargets.querySelectorAll('.btn-vote').forEach(b => {
        b.disabled = false;
        b.classList.remove('voted');
      });
      btn.disabled = true;
      btn.classList.add('voted');
      // Update the current vote display
      updateVoteTargets();
    });
    voteTargets.appendChild(btn);
  });
}

let myMafiaVote = null;
let mafiaVotesSubmitted = {};

// Get TTS service preference (from host's localStorage or default to browser)
function getTtsService() {
  // Try to get from localStorage (set by host)
  return localStorage.getItem('ttsService') || 'browser';
}

// Speak text using ElevenLabs (via server proxy)
async function speakTextWithElevenLabs(text) {
  try {
    const response = await fetch('/api/tts/elevenlabs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: text })
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('ElevenLabs API error:', response.status, errorData);
      // Fallback to browser TTS
      speakTextWithBrowser(text);
      return;
    }

    // Get audio blob and play it
    const audioBlob = await response.blob();
    const audioUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(audioUrl);
    
    audio.play().catch(err => {
      console.error('Error playing ElevenLabs audio:', err);
      speakTextWithBrowser(text);
    });
    
    // Clean up URL when done
    audio.onended = () => {
      URL.revokeObjectURL(audioUrl);
    };
  } catch (error) {
    console.error('Error with ElevenLabs TTS:', error);
    // Fallback to browser TTS
    speakTextWithBrowser(text);
  }
}

// Speak text using browser TTS
function speakTextWithBrowser(text) {
  if (!('speechSynthesis' in window)) {
    console.warn('Speech synthesis not supported');
    return;
  }
  
  // Cancel any ongoing speech
  window.speechSynthesis.cancel();
  
  const startSpeaking = () => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.85;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    
    // Try to use a natural voice
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = 
      voices.find(voice => voice.name.includes('Samantha') && voice.lang.startsWith('en')) ||
      voices.find(voice => voice.name.includes('Karen') && voice.lang.startsWith('en')) ||
      voices.find(voice => voice.name.includes('Victoria') && voice.lang.startsWith('en')) ||
      voices.find(voice => voice.name.includes('Alex') && voice.lang.startsWith('en')) ||
      voices.find(voice => voice.lang.startsWith('en'));
    
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }
    
    window.speechSynthesis.speak(utterance);
  };
  
  // Wait for voices to load if needed
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) {
    window.speechSynthesis.onvoiceschanged = () => {
      startSpeaking();
    };
    setTimeout(() => {
      startSpeaking();
    }, 1000);
  } else {
    startSpeaking();
  }
}

// Main speak function that routes to the appropriate service
function speakText(text) {
  const ttsService = getTtsService();
  
  if (ttsService === 'elevenlabs') {
    speakTextWithElevenLabs(text);
  } else {
    speakTextWithBrowser(text);
  }
}

function showNightAction(role, targets) {
  if (!gameState.alive) {
    nightActionSection.innerHTML = '<p>You are dead and cannot perform actions.</p>';
    return;
  }
  
  nightActionSection.innerHTML = '';
  myMafiaVote = null;
  mafiaVotesSubmitted = {};
  
  let actionText = '';
  if (role === 'mafia') {
    actionText = 'Vote for someone to kill (all mafia must agree):';
  } else if (role === 'detective') {
    actionText = 'Choose someone to investigate:';
  } else if (role === 'nurse') {
    actionText = 'Choose someone to protect:';
  }
  
  const title = document.createElement('h4');
  title.textContent = actionText;
  nightActionSection.appendChild(title);
  
  // For mafia, show voting interface (only if multiple mafia)
  if (role === 'mafia') {
    // Check if there are multiple mafia
    const aliveMafia = gameState.players.filter(p => p.alive && p.role === 'mafia');
    const multipleMafia = aliveMafia.length > 1;
    
    if (!multipleMafia) {
      // Single mafia - use standard interface
      const targetsDiv = document.createElement('div');
      targetsDiv.className = 'target-list';
      
      targets.forEach(target => {
        const btn = document.createElement('button');
        btn.className = 'btn btn-action';
        btn.textContent = target.name;
        btn.addEventListener('click', () => {
          socket.emit('night-action', {
            action: role,
            targetId: target.id
          });
          targetsDiv.querySelectorAll('.btn-action').forEach(b => b.disabled = true);
          const submittedMsg = document.createElement('p');
          submittedMsg.className = 'status-message success';
          submittedMsg.textContent = 'Action submitted! Waiting for other players...';
          nightActionSection.appendChild(submittedMsg);
        });
        targetsDiv.appendChild(btn);
      });
      
      nightActionSection.appendChild(targetsDiv);
      return;
    }
    
    // Multiple mafia - use voting interface
    // Show mafia partners at the top
    const partnersDiv = document.createElement('div');
    partnersDiv.className = 'mafia-partners';
    partnersDiv.style.cssText = 'padding: 15px; margin-bottom: 15px; background: rgba(220, 53, 69, 0.1); border-radius: 8px; border: 2px solid #dc3545;';
    
    // Get mafia partners from gameState.players
    const allMafia = gameState.players.filter(p => {
      if (!p.alive || p.role !== 'mafia') return false;
      const playerSocketId = p.socketId || p.id;
      return playerSocketId !== socket.id;
    });
    
    const partnersList = allMafia.map(p => p.name);
    
    if (partnersList.length > 0) {
      partnersDiv.innerHTML = `<strong>Your mafia partner${partnersList.length > 1 ? 's' : ''}:</strong> ${partnersList.join(', ')}`;
    } else {
      partnersDiv.innerHTML = '<strong>You are the only mafia member</strong>';
    }
    nightActionSection.appendChild(partnersDiv);
    
    const targetsDiv = document.createElement('div');
    targetsDiv.className = 'target-list';
    targetsDiv.id = 'mafia-targets-list';
    
    targets.forEach(target => {
      const row = document.createElement('div');
      row.className = 'mafia-vote-row';
      row.dataset.targetId = target.id;
      
      const btn = document.createElement('button');
      btn.className = 'btn btn-action';
      btn.textContent = target.name;
      btn.addEventListener('click', () => {
        // Update vote
        myMafiaVote = target.id;
        
        // Highlight selected row
        targetsDiv.querySelectorAll('.mafia-vote-row').forEach(r => {
          r.classList.remove('selected');
        });
        row.classList.add('selected');
        
        // Update button states
        targetsDiv.querySelectorAll('.btn-action').forEach(b => {
          b.classList.remove('voted');
        });
        btn.classList.add('voted');
        
        // Submit vote
        socket.emit('night-action', {
          vote: true,
          targetId: target.id
        });
      });
      
      const voteIndicator = document.createElement('div');
      voteIndicator.className = 'mafia-vote-indicator';
      voteIndicator.innerHTML = '<span class="vote-markers"></span>';
      
      row.appendChild(btn);
      row.appendChild(voteIndicator);
      targetsDiv.appendChild(row);
    });
    
    nightActionSection.appendChild(targetsDiv);
    
    // Add submit button for mafia
    const submitBtn = document.createElement('button');
    submitBtn.id = 'mafia-submit-btn';
    submitBtn.className = 'btn btn-primary';
    submitBtn.textContent = 'Submit Vote';
    submitBtn.disabled = true;
    submitBtn.style.marginTop = '15px';
    submitBtn.addEventListener('click', () => {
      if (myMafiaVote) {
        socket.emit('night-action', {
          finalize: true
        });
        submitBtn.disabled = true;
        submitBtn.textContent = 'Vote Submitted';
      }
    });
    nightActionSection.appendChild(submitBtn);
    
    // Status message
    const statusMsg = document.createElement('p');
    statusMsg.id = 'mafia-vote-status';
    statusMsg.className = 'status-message';
    statusMsg.textContent = 'Select a target and submit your vote';
    nightActionSection.appendChild(statusMsg);
    
    return;
  }
  
  // Civilians have no actions during night - removed
  
  // For non-mafia roles, use standard interface
  const targetsDiv = document.createElement('div');
  targetsDiv.className = 'target-list';
  
  targets.forEach(target => {
    const btn = document.createElement('button');
    btn.className = 'btn btn-action';
    btn.textContent = target.name;
    btn.addEventListener('click', () => {
      // Double-check we're in night phase
      if (gameState.phase !== 'night') {
        console.error('Attempted night action but phase is:', gameState.phase);
        alert('Error: Not in night phase. Current phase: ' + gameState.phase);
        return;
      }
      
      console.log(`Submitting night action: role=${role}, targetId=${target.id}`);
      socket.emit('night-action', {
        action: role,
        targetId: target.id
      });
      // Disable all buttons after clicking
      targetsDiv.querySelectorAll('.btn-action').forEach(b => b.disabled = true);
      // For non-detective roles, show submitted message
      if (role !== 'detective') {
        const submittedMsg = document.createElement('p');
        submittedMsg.className = 'status-message success';
        submittedMsg.textContent = 'Action submitted! Waiting for other players...';
        nightActionSection.appendChild(submittedMsg);
      }
    });
    targetsDiv.appendChild(btn);
  });
  
  nightActionSection.appendChild(targetsDiv);
}

let playerVoteChart = null;

function displayVotes(voteCounts, voters) {
  // Find players with their IDs (could be socketId or id)
  const sortedVotes = Object.entries(voteCounts)
    .map(([playerId, count]) => {
      const player = gameState.players.find(p => (p.socketId === playerId || p.id === playerId));
      return { playerId, name: player ? player.name : 'Unknown', count };
    })
    .filter(v => v.count > 0)
    .sort((a, b) => b.count - a.count);

  // Clear and create chart container
  voteDisplay.innerHTML = '<h4>Live Vote Count</h4><canvas id="player-vote-chart"></canvas>';
  
  if (sortedVotes.length === 0) {
    voteDisplay.innerHTML += '<p>No votes yet</p>';
    if (playerVoteChart) {
      playerVoteChart.destroy();
      playerVoteChart = null;
    }
    return;
  }

  const ctx = document.getElementById('player-vote-chart');
  if (!ctx) return;

  // Destroy existing chart if it exists
  if (playerVoteChart) {
    playerVoteChart.destroy();
  }

  const aliveCount = gameState.players.filter(p => p.alive).length;
  const labels = sortedVotes.map(v => v.name);
  const data = sortedVotes.map(v => v.count);
  const maxVotes = Math.max(...data, 1);
  
  // Color bars based on vote count (red for highest, gradient for others)
  const backgroundColors = sortedVotes.map((v) => {
    if (v.count === maxVotes && maxVotes > 0) {
      return 'rgba(220, 53, 69, 0.8)'; // Red for highest
    }
    return `rgba(102, 126, 234, ${0.6 + (v.count / maxVotes) * 0.4})`; // Gradient blue
  });

  playerVoteChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [{
        label: 'Votes',
        data: data,
        backgroundColor: backgroundColors,
        borderColor: backgroundColors.map(c => c.replace('0.8', '1').replace('0.6', '1').replace('0.4', '1')),
        borderWidth: 2,
        borderRadius: 8
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          callbacks: {
            afterLabel: function(context) {
              const playerId = sortedVotes[context.dataIndex].playerId;
              if (voters && voters[playerId]) {
                return 'Voted by: ' + voters[playerId].map(v => v.name).join(', ');
              }
              return '';
            }
          }
        }
      },
      scales: {
        x: {
          beginAtZero: true,
          max: Math.max(maxVotes + 1, aliveCount),
          ticks: {
            stepSize: 1
          },
          grid: {
            color: 'rgba(0, 0, 0, 0.1)'
          }
        },
        y: {
          grid: {
            display: false
          }
        }
      },
      animation: {
        duration: 500,
        easing: 'easeOutQuart'
      }
    }
  });
  
  // Also show a list of who voted for whom below the chart
  const votersList = document.createElement('div');
  votersList.className = 'voters-list';
  votersList.innerHTML = '<h5>Who Voted for Whom:</h5>';
  
  Object.entries(voters || {}).forEach(([targetId, voterList]) => {
    const targetPlayer = gameState.players.find(p => (p.socketId === targetId || p.id === targetId));
    if (targetPlayer && voterList.length > 0) {
      const div = document.createElement('div');
      div.className = 'voter-item';
      div.innerHTML = `
        <strong>${targetPlayer.name}:</strong> ${voterList.map(v => v.name).join(', ')}
      `;
      votersList.appendChild(div);
    }
  });
  
  voteDisplay.appendChild(votersList);
}

function displayVoteResults(data) {
  const div = document.createElement('div');
  div.className = 'result-message';
  
  if (data.eliminated) {
    div.className += ' eliminated';
    div.innerHTML = `
      <h4>${data.eliminated.name} has been eliminated!</h4>
      <p>They were a ${data.eliminated.role}</p>
    `;
  } else {
    div.textContent = data.message || 'No one was eliminated';
  }
  
  voteDisplay.appendChild(div);
}

function displayNightResults(data) {
  resultsContent.innerHTML = '';

  if (data.killed) {
    const div = document.createElement('div');
    div.className = 'result-message killed';
    div.innerHTML = `
      <h4>💀 ${data.killed.name} was killed!</h4>
      <p>They were a ${data.killed.role}</p>
    `;
    resultsContent.appendChild(div);
  } else if (data.protected) {
    const div = document.createElement('div');
    div.className = 'result-message protected';
    div.innerHTML = `
      <h4>🛡️ ${data.protected.name} was protected!</h4>
      <p>No one was killed tonight.</p>
    `;
    resultsContent.appendChild(div);
  } else {
    const div = document.createElement('div');
    div.className = 'result-message';
    div.textContent = 'No one was killed tonight.';
    resultsContent.appendChild(div);
  }

  // Show investigation result only to detective
  if (data.investigated && gameState.myRole === 'detective') {
    const div = document.createElement('div');
    div.className = 'result-message investigated';
    div.innerHTML = `
      <h4>🔍 Investigation Result</h4>
      <p>You investigated: ${data.investigated.name}</p>
      <p><strong>Result: ${data.investigationResult ? '🔴 Mafia' : '🟢 Not Mafia'}</strong></p>
    `;
    resultsContent.appendChild(div);
  }
}

function showFinalRoles(players, civilianGuessesHistory) {
  finalRoles.innerHTML = '<h3>All Players and Their Roles:</h3>';
  const playersList = players || gameState.players;
  
  if (!playersList || playersList.length === 0) {
    finalRoles.innerHTML += '<p>No players found.</p>';
    return;
  }
  
  // Sort players: alive first, then by role
  const sortedPlayers = [...playersList].sort((a, b) => {
    if (a.alive !== b.alive) {
      return a.alive ? -1 : 1; // Alive players first
    }
    // Then sort by role (mafia, detective, nurse, civilian)
    const roleOrder = { mafia: 0, detective: 1, nurse: 2, civilian: 3 };
    const aOrder = roleOrder[a.role] !== undefined ? roleOrder[a.role] : 99;
    const bOrder = roleOrder[b.role] !== undefined ? roleOrder[b.role] : 99;
    return aOrder - bOrder;
  });
  
  sortedPlayers.forEach(player => {
    const div = document.createElement('div');
    div.className = 'player-item final-role-item';
    div.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 15px; margin: 10px 0; background: rgba(255, 255, 255, 0.1); border-radius: 8px;';
    div.innerHTML = `
      <div style="display: flex; align-items: center; gap: 10px;">
        <span style="font-size: 1.2em; font-weight: 600;">${player.name}</span>
        ${!player.alive ? '<span class="dead-badge" style="background: #e74c3c; color: white; padding: 4px 8px; border-radius: 4px; font-size: 0.8em;">💀 Dead</span>' : '<span style="color: #2ecc71; font-weight: 600;">✓ Alive</span>'}
      </div>
      <span class="role-badge role-${player.role}" style="font-size: 1.1em; padding: 8px 16px;">${player.role.charAt(0).toUpperCase() + player.role.slice(1)}</span>
    `;
    finalRoles.appendChild(div);
  });
  
  // Display civilian guesses history if available
  console.log('Civilian guesses history:', civilianGuessesHistory);
  if (civilianGuessesHistory && civilianGuessesHistory.length > 0) {
    const guessesSection = document.createElement('div');
    guessesSection.style.cssText = 'margin-top: 40px; padding-top: 30px; border-top: 2px solid rgba(255, 255, 255, 0.2);';
    guessesSection.innerHTML = '<h3>Civilian Guesses by Night:</h3>';
    
    civilianGuessesHistory.forEach((nightData, index) => {
      const nightDiv = document.createElement('div');
      nightDiv.style.cssText = 'margin: 20px 0; padding: 20px; background: rgba(0, 0, 0, 0.2); border-radius: 8px;';
      nightDiv.innerHTML = `<h4 style="margin-top: 0; color: #ffc107;">Night ${nightData.night}</h4>`;
      
      const guesses = nightData.guesses || {};
      const guessesList = Object.entries(guesses);
      
      if (guessesList.length === 0) {
        nightDiv.innerHTML += '<p style="color: rgba(255, 255, 255, 0.6);">No guesses recorded this night.</p>';
      } else {
        const table = document.createElement('table');
        table.style.cssText = 'width: 100%; border-collapse: collapse; margin-top: 10px;';
        table.innerHTML = `
          <thead>
            <tr style="border-bottom: 2px solid rgba(255, 255, 255, 0.3);">
              <th style="text-align: left; padding: 10px; color: #ffc107;">Player</th>
              <th style="text-align: left; padding: 10px; color: #dc3545;">Mafia Guess</th>
              <th style="text-align: left; padding: 10px; color: #007bff;">Detective Guess</th>
              <th style="text-align: left; padding: 10px; color: #28a745;">Nurse Guess</th>
            </tr>
          </thead>
          <tbody>
        `;
        
        guessesList.forEach(([socketId, guess]) => {
          const row = document.createElement('tr');
          row.style.cssText = 'border-bottom: 1px solid rgba(255, 255, 255, 0.1);';
          
          // Find actual roles for comparison
          const actualMafia = playersList.find(p => p.role === 'mafia');
          const actualDetective = playersList.find(p => p.role === 'detective');
          const actualNurse = playersList.find(p => p.role === 'nurse');
          
          const getGuessCell = (guessName, actualPlayer) => {
            if (!guessName) return '<td style="padding: 10px; color: rgba(255, 255, 255, 0.5);">-</td>';
            const isCorrect = actualPlayer && actualPlayer.name === guessName;
            const color = isCorrect ? '#2ecc71' : '#e74c3c';
            const icon = isCorrect ? '✓' : '✗';
            return `<td style="padding: 10px; color: ${color}; font-weight: ${isCorrect ? '600' : '400'};">${icon} ${guessName}</td>`;
          };
          
          row.innerHTML = `
            <td style="padding: 10px; font-weight: 600;">${guess.playerName}</td>
            ${getGuessCell(guess.mafia, actualMafia)}
            ${getGuessCell(guess.detective, actualDetective)}
            ${getGuessCell(guess.nurse, actualNurse)}
          `;
          table.querySelector('tbody').appendChild(row);
        });
        
        table.innerHTML += '</tbody>';
        nightDiv.appendChild(table);
      }
      
      guessesSection.appendChild(nightDiv);
    });
    
    finalRoles.appendChild(guessesSection);
  }
}

// Get initial state on load
socket.emit('get-game-state');

