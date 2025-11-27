const socket = io();

let gameState = {
  phase: 'lobby',
  players: [],
  dayNumber: 0,
  lastElimination: null
};

// Set game URL
const gameUrl = window.location.origin;
document.getElementById('game-url').value = gameUrl;

// Copy URL button
document.getElementById('copy-url-btn').addEventListener('click', async () => {
  const urlInput = document.getElementById('game-url');
  const url = urlInput.value;
  
  try {
    await navigator.clipboard.writeText(url);
    const btn = document.getElementById('copy-url-btn');
    const originalText = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => {
      btn.textContent = originalText;
    }, 2000);
  } catch (err) {
    // Fallback for older browsers
    urlInput.select();
    document.execCommand('copy');
    const btn = document.getElementById('copy-url-btn');
    const originalText = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => {
      btn.textContent = originalText;
    }, 2000);
  }
});

// DOM elements
const lobbySection = document.getElementById('lobby-section');
const gameSection = document.getElementById('game-section');
const playersList = document.getElementById('players-list');
const startGameBtn = document.getElementById('start-game-btn');
const roleConfig = document.getElementById('role-config');
const mafiaSlider = document.getElementById('mafia-slider');
const detectiveSlider = document.getElementById('detective-slider');
const nurseSlider = document.getElementById('nurse-slider');
const mafiaCount = document.getElementById('mafia-count');
const detectiveCount = document.getElementById('detective-count');
const nurseCount = document.getElementById('nurse-count');
const civilianCount = document.getElementById('civilian-count');
const storyServiceRadios = document.querySelectorAll('input[name="story-service"]');
const phaseTitle = document.getElementById('phase-title');
const aliveCount = document.getElementById('alive-count');
const dayControls = document.getElementById('day-controls');
const nightControls = document.getElementById('night-controls');
const voteDisplay = document.getElementById('vote-display');
const endVoteBtn = document.getElementById('end-vote-btn');
const nightStatus = document.getElementById('night-status');
const nightActionsStatus = document.getElementById('night-actions-status');
const summarySection = document.getElementById('summary-section');
const summaryTitle = document.getElementById('summary-title');
const summaryMessage = document.getElementById('summary-message');
const summaryDetails = document.getElementById('summary-details');
const resultsSection = document.getElementById('results-section');
const nightResults = document.getElementById('night-results');
const gameOverSection = document.getElementById('game-over-section');
const winnerMessage = document.getElementById('winner-message');
const newGameBtn = document.getElementById('new-game-btn');
const playersStatus = document.getElementById('players-status');

// Update role counts
function updateRoleCounts() {
  const playerCount = gameState.players.length;
  const mafia = parseInt(mafiaSlider.value);
  const detective = parseInt(detectiveSlider.value);
  const nurse = parseInt(nurseSlider.value);
  const civilian = playerCount - mafia - detective - nurse;

  mafiaCount.textContent = mafia;
  detectiveCount.textContent = detective;
  nurseCount.textContent = nurse;
  civilianCount.textContent = Math.max(0, civilian);

  startGameBtn.disabled = playerCount < 4 || civilian < 0;
}

mafiaSlider.addEventListener('input', updateRoleCounts);
detectiveSlider.addEventListener('input', updateRoleCounts);
nurseSlider.addEventListener('input', updateRoleCounts);

// Socket events
socket.on('game-state', (data) => {
  gameState.phase = data.phase;
  gameState.players = data.players || [];
  gameState.dayNumber = data.dayNumber || 0;
  
  if (data.phase === 'lobby') {
    lobbySection.style.display = 'block';
    gameSection.style.display = 'none';
    updatePlayersList();
    updateRoleCounts();
  } else {
    // Game has started
    lobbySection.style.display = 'none';
    gameSection.style.display = 'block';
    
    // Show appropriate phase controls
    if (data.phase === 'day') {
      dayControls.style.display = 'block';
      nightControls.style.display = 'none';
      resultsSection.style.display = 'none';
      endVoteBtn.disabled = false;
    } else if (data.phase === 'night') {
      dayControls.style.display = 'none';
      nightControls.style.display = 'block';
      resultsSection.style.display = 'none';
    }
    
    updateGameDisplay();
    
    // Show vote data if in day phase
    if (data.phase === 'day' && data.votes) {
      displayVotes(data.votes, data.voters);
    }
  }
});

socket.on('lobby-update', (data) => {
  gameState.players = data.players;
  updatePlayersList();
  updateRoleCounts();
});

socket.on('game-started', (data) => {
  gameState.phase = data.phase;
  gameState.players = data.players;
  gameState.dayNumber = data.dayNumber;
  
  lobbySection.style.display = 'none';
  gameSection.style.display = 'block';
  dayControls.style.display = 'block';
  nightControls.style.display = 'none';
  resultsSection.style.display = 'none';
  voteDisplay.innerHTML = '';
  endVoteBtn.disabled = false;
  
  updateGameDisplay();
});

socket.on('day-started', (data) => {
  gameState.phase = 'day';
  gameState.dayNumber = data.dayNumber;
  
  dayControls.style.display = 'block';
  nightControls.style.display = 'none';
  resultsSection.style.display = 'none';
  summarySection.style.display = 'none';
  voteDisplay.innerHTML = '';
  endVoteBtn.disabled = false;
  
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
});

socket.on('night-started', (data) => {
  gameState.phase = 'night';
  gameState.dayNumber = data.dayNumber;
  
  dayControls.style.display = 'none';
  nightControls.style.display = 'block';
  resultsSection.style.display = 'none';
  nightActionsStatus.innerHTML = '';
  
  updateGameDisplay();
  updateNightStatus();
});

socket.on('vote-update', (data) => {
  displayVotes(data.votes, data.voters);
});

socket.on('vote-results', (data) => {
  displayVoteResults(data);
  // Update game state with eliminated player
  if (data.eliminated) {
    const player = gameState.players.find(p => (p.socketId === data.eliminated.id || p.id === data.eliminated.id));
    if (player) {
      player.alive = false;
      updateGameDisplay();
    }
  }
  // Disable the button after ending vote (night will start automatically)
  endVoteBtn.disabled = true;
  // Hide day controls
  dayControls.style.display = 'none';
});

socket.on('day-summary', (data) => {
  // Show summary screen
  summarySection.style.display = 'block';
  summaryTitle.textContent = 'Day Summary';
  summaryMessage.textContent = data.message;
  summaryDetails.innerHTML = '';
  
  // Store last elimination for banner display
  gameState.lastElimination = data.message;
  
  // Hide other sections
  dayControls.style.display = 'none';
  nightControls.style.display = 'none';
  resultsSection.style.display = 'none';
});

socket.on('night-started', (data) => {
  // Hide summary when night starts
  summarySection.style.display = 'none';
  
  gameState.phase = 'night';
  gameState.dayNumber = data.dayNumber;
  gameState.nightSubPhase = null;
  
  dayControls.style.display = 'none';
  nightControls.style.display = 'block';
  resultsSection.style.display = 'none';
  nightActionsStatus.innerHTML = '<p>Night phase starting...</p>';
  
  updateGameDisplay();
  updateNightStatus();
});

socket.on('night-announcement', (data) => {
  gameState.nightSubPhase = data.subPhase;
  nightStatus.textContent = data.message;
  nightActionsStatus.innerHTML = `<p><strong>Current Phase:</strong> ${data.message}</p>`;
  
  // Speak the announcement on host side too
  speakText(data.message);
});

socket.on('night-music-start', () => {
  const music = document.getElementById('night-music');
  if (music) {
    music.play().catch(err => {
      console.warn('Could not play music:', err);
    });
  }
});

socket.on('night-music-stop', () => {
  const music = document.getElementById('night-music');
  if (music) {
    music.pause();
    music.currentTime = 0;
  }
});

// Text-to-speech function for host
// Get TTS service preference
function getTtsService() {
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
  
  window.speechSynthesis.cancel();
  
  const startSpeaking = () => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.85;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    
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

socket.on('night-results', (data) => {
  // Hide night controls
  nightControls.style.display = 'none';
  resultsSection.style.display = 'none';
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
  nightControls.style.display = 'none';
  resultsSection.style.display = 'none';
  dayControls.style.display = 'none';
  
  // Update game state with killed player
  if (data.results.killed) {
    const player = gameState.players.find(p => (p.socketId === data.results.killed.id || p.id === data.results.killed.id));
    if (player) {
      player.alive = false;
      updateGameDisplay();
    }
  }
  
  // Read the story using text-to-speech
  console.log('Night summary received, story:', data.story);
  if (data.story && data.story.trim()) {
    readStory(data.story);
  } else {
    console.warn('No story to read or story is empty');
    // Still notify server that speech is complete if there's no story
    socket.emit('speech-complete');
  }
});

// Text-to-speech function
let speechInProgress = false;

function readStory(text) {
  console.log('readStory called with text:', text);
  
  // Check if browser supports speech synthesis
  if (!('speechSynthesis' in window)) {
    console.warn('Speech synthesis not supported in this browser - sending speech-complete immediately');
    socket.emit('speech-complete');
    return;
  }
  
  if (!text || !text.trim()) {
    console.warn('No text provided to readStory');
    socket.emit('speech-complete');
    return;
  }
  
  // Cancel any ongoing speech
  window.speechSynthesis.cancel();
  speechInProgress = true;
  
  // Wait a moment for voices to load if needed
  const startSpeaking = () => {
    console.log('startSpeaking called');
      // Create speech utterance
      const utterance = new SpeechSynthesisUtterance(text);
      
      // Configure voice settings for more natural speech
      utterance.rate = 0.85; // Slightly slower for dramatic effect
      utterance.pitch = 1.0;
      utterance.volume = 1.0;
      
      // Try to use the most lifelike voice available
      const voices = window.speechSynthesis.getVoices();
      
      // Prefer high-quality, natural voices (order of preference)
      const preferredVoice = 
        voices.find(voice => voice.name.includes('Samantha') && voice.lang.startsWith('en')) ||
        voices.find(voice => voice.name.includes('Karen') && voice.lang.startsWith('en')) ||
        voices.find(voice => voice.name.includes('Victoria') && voice.lang.startsWith('en')) ||
        voices.find(voice => voice.name.includes('Alex') && voice.lang.startsWith('en')) ||
        voices.find(voice => voice.name.includes('Enhanced') && voice.lang.startsWith('en')) ||
        voices.find(voice => voice.name.includes('Premium') && voice.lang.startsWith('en')) ||
        voices.find(voice => voice.name.includes('Neural') && voice.lang.startsWith('en')) ||
        voices.find(voice => voice.name.includes('Female') && voice.lang.startsWith('en')) ||
        voices.find(voice => voice.lang.startsWith('en-US') && voice.localService === false) || // Cloud voices are often better
        voices.find(voice => voice.lang.startsWith('en'));
      
      if (preferredVoice) {
        utterance.voice = preferredVoice;
        console.log('Using voice:', preferredVoice.name);
      }
      
      // When speech ends, notify server to start day phase
      utterance.onend = () => {
        console.log('Story reading completed - sending speech-complete');
        speechInProgress = false;
        // Notify server that speech is done
        socket.emit('speech-complete');
      };
      
      utterance.onerror = (error) => {
        console.error('Speech synthesis error:', error);
        speechInProgress = false;
        // If speech fails, notify server anyway after a delay
        setTimeout(() => {
          console.log('Speech error - sending speech-complete after delay');
          socket.emit('speech-complete');
        }, 1000);
      };
      
      // Start speaking
      console.log('Starting speech synthesis with text:', text.substring(0, 100) + '...');
      try {
        window.speechSynthesis.speak(utterance);
        console.log('Speech synthesis started successfully');
      } catch (error) {
        console.error('Error starting speech synthesis:', error);
        speechInProgress = false;
        socket.emit('speech-complete');
      }
      
      // Safety timeout - if speech doesn't complete in 30 seconds, send complete signal
      setTimeout(() => {
        if (speechInProgress) {
          console.log('Speech timeout (30s) - sending speech-complete');
          window.speechSynthesis.cancel();
          speechInProgress = false;
          socket.emit('speech-complete');
        }
      }, 30000);
    };
    
    // If voices aren't loaded yet, wait for them
    const voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) {
      window.speechSynthesis.onvoiceschanged = () => {
        startSpeaking();
      };
      // Also set a timeout in case voices never load
      setTimeout(() => {
        startSpeaking();
      }, 1000);
    } else {
      startSpeaking();
    }
}

// Load voices when available (some browsers need this)
if ('speechSynthesis' in window) {
  // Load voices immediately
  window.speechSynthesis.getVoices();
  
  window.speechSynthesis.onvoiceschanged = () => {
    // Voices loaded - log available voices for debugging
    const voices = window.speechSynthesis.getVoices();
    console.log('Available voices:', voices.map(v => v.name).filter((v, i, a) => a.indexOf(v) === i));
  };
}

socket.on('game-over', (data) => {
  // Hide all other sections
  dayControls.style.display = 'none';
  nightControls.style.display = 'none';
  resultsSection.style.display = 'none';
  summarySection.style.display = 'none';
  lobbySection.style.display = 'none';
  
  // Show game over section
  gameOverSection.style.display = 'block';
  winnerMessage.textContent = data.message;
  
  // Show all players' roles
  if (data.players) {
    showFinalRoles(data.players, data.civilianGuesses || []);
  } else {
    showFinalRoles(gameState.players, data.civilianGuesses || []);
  }
});

socket.on('game-reset', (data) => {
  // Reset game state (players will be updated by lobby-update event)
  gameState.phase = 'lobby';
  gameState.dayNumber = 0;
  gameState.lastElimination = null;
  
  // Hide all game sections
  gameSection.style.display = 'none';
  dayControls.style.display = 'none';
  nightControls.style.display = 'none';
  resultsSection.style.display = 'none';
  summarySection.style.display = 'none';
  gameOverSection.style.display = 'none';
  
  // Show lobby section
  lobbySection.style.display = 'block';
  
  // Clear vote display
  voteDisplay.innerHTML = '';
  
  // Update display (players will be updated by lobby-update event)
  updatePlayersList();
  updateRoleCounts();
  
  // Re-enable start game button (will be enabled when players join via updateRoleCounts)
  startGameBtn.disabled = true;
});

socket.on('error', (data) => {
  alert('Error: ' + data.message);
});

// Get initial state
socket.emit('get-game-state');

// Functions
function updatePlayersList() {
  playersList.innerHTML = '';
  if (gameState.players.length === 0) {
    playersList.innerHTML = '<p>No players yet. Share the URL with players!</p>';
    return;
  }
  
  gameState.players.forEach(player => {
    const div = document.createElement('div');
    div.className = 'player-item';
    div.innerHTML = `
      <span class="player-name">${player.name}</span>
      ${player.role ? `<span class="player-role">${player.role}</span>` : ''}
      ${!player.alive ? '<span class="dead">💀</span>' : ''}
    `;
    playersList.appendChild(div);
  });
}

function updateGameDisplay() {
  phaseTitle.textContent = `Day ${gameState.dayNumber}`;
  const alive = gameState.players.filter(p => p.alive).length;
  aliveCount.textContent = `${alive} players alive`;
  updatePlayersStatus();
}

function updatePlayersStatus() {
  playersStatus.innerHTML = '<h3>Players</h3>';
  gameState.players.forEach(player => {
    const div = document.createElement('div');
    div.className = 'player-status-item';
    div.innerHTML = `
      <span>${player.name}</span>
      <span class="role-badge">${player.role || '?'}</span>
      ${!player.alive ? '<span class="dead-badge">Dead</span>' : '<span class="alive-badge">Alive</span>'}
    `;
    playersStatus.appendChild(div);
  });
}

let voteChart = null;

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
  voteDisplay.innerHTML = '<h4>Live Vote Count</h4><canvas id="vote-chart"></canvas>';
  
  if (sortedVotes.length === 0) {
    voteDisplay.innerHTML += '<p>No votes yet</p>';
    if (voteChart) {
      voteChart.destroy();
      voteChart = null;
    }
    return;
  }

  const ctx = document.getElementById('vote-chart');
  if (!ctx) return;

  // Destroy existing chart if it exists
  if (voteChart) {
    voteChart.destroy();
  }

  const aliveCount = gameState.players.filter(p => p.alive).length;
  const labels = sortedVotes.map(v => v.name);
  const data = sortedVotes.map(v => v.count);
  const maxVotes = Math.max(...data, 1);
  
  // Color bars based on vote count (red for highest, gradient for others)
  const backgroundColors = sortedVotes.map((v, i) => {
    if (v.count === maxVotes && maxVotes > 0) {
      return 'rgba(220, 53, 69, 0.8)'; // Red for highest
    }
    return `rgba(102, 126, 234, ${0.6 + (v.count / maxVotes) * 0.4})`; // Gradient blue
  });

  voteChart = new Chart(ctx, {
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
  if (data.eliminated) {
    const div = document.createElement('div');
    div.className = 'result-message eliminated';
    div.innerHTML = `
      <h4>${data.eliminated.name} has been eliminated!</h4>
      <p>They were a ${data.eliminated.role}</p>
    `;
    voteDisplay.appendChild(div);
  } else {
    const div = document.createElement('div');
    div.className = 'result-message';
    div.textContent = data.message || 'No one was eliminated';
    voteDisplay.appendChild(div);
  }
}

function displayNightResults(data) {
  resultsSection.style.display = 'block';
  nightResults.innerHTML = '';

  if (data.killed) {
    const div = document.createElement('div');
    div.className = 'result-message killed';
    div.innerHTML = `
      <h4>💀 ${data.killed.name} was killed!</h4>
      <p>They were a ${data.killed.role}</p>
    `;
    nightResults.appendChild(div);
  } else if (data.protected) {
    const div = document.createElement('div');
    div.className = 'result-message protected';
    div.innerHTML = `
      <h4>🛡️ ${data.protected.name} was protected!</h4>
      <p>No one was killed tonight.</p>
    `;
    nightResults.appendChild(div);
  } else {
    const div = document.createElement('div');
    div.className = 'result-message';
    div.textContent = 'No one was killed tonight.';
    nightResults.appendChild(div);
  }

  if (data.investigated) {
    const div = document.createElement('div');
    div.className = 'result-message investigated';
    div.innerHTML = `
      <p><strong>Detective investigated:</strong> ${data.investigated.name}</p>
      <p>Result: ${data.investigationResult ? '🔴 Mafia' : '🟢 Not Mafia'}</p>
    `;
    nightResults.appendChild(div);
  }
}

function updateNightStatus() {
  // This would ideally show which players have submitted actions
  // For now, just show a waiting message
  nightStatus.textContent = 'Waiting for night actions...';
}

// Button handlers
startGameBtn.addEventListener('click', () => {
  if (startGameBtn.disabled) {
    console.log('Start button is disabled');
    return;
  }
  
  const roleConfig = {
    mafia: parseInt(mafiaSlider.value),
    detective: parseInt(detectiveSlider.value),
    nurse: parseInt(nurseSlider.value),
    civilian: parseInt(civilianCount.textContent)
  };
  
  // Get selected story service
  const storyService = document.querySelector('input[name="story-service"]:checked')?.value || 'ollama';
  
  console.log('Starting game with config:', roleConfig);
  console.log('Story service:', storyService);
  console.log('Current players:', gameState.players.length);
  
  socket.emit('start-game', roleConfig);
  socket.emit('set-story-service', storyService);
});

// Update story service when selection changes
storyServiceRadios.forEach(radio => {
  radio.addEventListener('change', (e) => {
    if (e.target.checked) {
      const selectedService = e.target.value;
      socket.emit('set-story-service', selectedService);
      console.log('Story service changed to:', selectedService);
    }
  });
});

// TTS Service Selection
const ttsServiceRadios = document.querySelectorAll('input[name="tts-service"]');
const elevenlabsStatus = document.getElementById('elevenlabs-status');
const elevenlabsStatusIcon = document.getElementById('elevenlabs-status-icon');
const elevenlabsStatusMessage = document.getElementById('elevenlabs-status-message');

// Check ElevenLabs availability
function checkElevenLabsAvailability() {
  fetch('/api/tts/elevenlabs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'test' })
  })
  .then(response => {
    if (response.ok) {
      elevenlabsStatusIcon.textContent = '✅';
      elevenlabsStatusMessage.textContent = 'ElevenLabs is configured and available';
      elevenlabsStatus.style.background = 'rgba(40, 167, 69, 0.2)';
      return true;
    } else {
      throw new Error('Not configured');
    }
  })
  .catch(error => {
    elevenlabsStatusIcon.textContent = '❌';
    elevenlabsStatusMessage.textContent = 'ElevenLabs API key not configured in .env file';
    elevenlabsStatus.style.background = 'rgba(220, 53, 69, 0.2)';
    return false;
  });
}

// Function to broadcast TTS service to all clients
function broadcastTtsService() {
  const selectedService = document.querySelector('input[name="tts-service"]:checked')?.value || 'browser';
  socket.emit('set-tts-service', { service: selectedService });
}

// Show/hide ElevenLabs status based on selection
ttsServiceRadios.forEach(radio => {
  radio.addEventListener('change', (e) => {
    if (e.target.checked) {
      const selectedService = e.target.value;
      if (selectedService === 'elevenlabs') {
        elevenlabsStatus.style.display = 'block';
        checkElevenLabsAvailability();
      } else {
        elevenlabsStatus.style.display = 'none';
      }
      // Store in localStorage
      localStorage.setItem('ttsService', selectedService);
      // Broadcast to all clients
      broadcastTtsService();
    }
  });
});

// Load saved TTS service preference
const savedTtsService = localStorage.getItem('ttsService') || 'browser';
if (savedTtsService === 'elevenlabs') {
  document.getElementById('tts-service-elevenlabs').checked = true;
  elevenlabsStatus.style.display = 'block';
  checkElevenLabsAvailability();
} else {
  document.getElementById('tts-service-browser').checked = true;
}

// Broadcast TTS service on page load
setTimeout(() => {
  broadcastTtsService();
}, 1000);

endVoteBtn.addEventListener('click', () => {
  socket.emit('end-vote');
});

newGameBtn.addEventListener('click', () => {
  if (confirm('Are you sure you want to start a new game? This will reset all roles and bring everyone back to the lobby.')) {
    socket.emit('new-game');
  }
});

function showFinalRoles(players, civilianGuessesHistory) {
  const finalRoles = document.getElementById('final-roles');
  if (!finalRoles) return;
  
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

// Show role config when players join
socket.on('lobby-update', () => {
  if (gameState.players.length > 0) {
    roleConfig.style.display = 'block';
  }
});

