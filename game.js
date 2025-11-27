class Game {
  constructor() {
    this.players = [];
    this.phase = 'lobby'; // lobby, day, night
    this.dayNumber = 0;
    this.nightActions = {}; // socketId -> { action, targetId }
    this.votes = {}; // socketId -> targetId
    this.mafiaVotes = {}; // socketId -> targetId (for mafia voting)
    this.mafiaVotesSubmitted = {}; // socketId -> boolean (track if mafia has submitted their vote)
    this.civilianGuesses = {}; // socketId -> { mafia: targetId, detective: targetId, nurse: targetId }
    this.civilianGuessesHistory = []; // Array of { night: number, guesses: {...} } for each night
    this.roleConfig = null;
  }

  addPlayer(socketId, name) {
    // Check if name is already taken
    if (this.players.some(p => p.name.toLowerCase() === name.toLowerCase())) {
      return null;
    }

    const player = {
      socketId,
      name,
      role: null,
      alive: true,
      protected: false
    };

    this.players.push(player);
    return player;
  }

  removePlayer(socketId) {
    this.players = this.players.filter(p => p.socketId !== socketId);
  }

  getPlayer(socketId) {
    return this.players.find(p => p.socketId === socketId);
  }

  getPlayerByName(name) {
    return this.players.find(p => p.name.toLowerCase() === name.toLowerCase());
  }

  updatePlayerSocketId(oldSocketId, newSocketId) {
    const player = this.getPlayer(oldSocketId);
    if (player) {
      player.socketId = newSocketId;
      return player;
    }
    return null;
  }

  reconnectPlayer(name, newSocketId) {
    const player = this.getPlayerByName(name);
    if (player) {
      // Update socket ID for reconnection
      player.socketId = newSocketId;
      return player;
    }
    return null;
  }

  getPlayers() {
    return this.players.map(p => ({
      id: p.socketId,
      name: p.name,
      role: p.role,
      alive: p.alive
    }));
  }

  getAlivePlayers() {
    return this.players.filter(p => p.alive);
  }

  startGame(roleConfig) {
    this.roleConfig = roleConfig || this.getDefaultRoleConfig();
    this.assignRoles();
    this.phase = 'day';
    this.dayNumber = 1;
    this.votes = {};
    this.nightActions = {};
  }

  getDefaultRoleConfig() {
    const playerCount = this.players.length;
    
    // For very small games (3-4 players), use minimal roles
    if (playerCount === 3) {
      return {
        mafia: 1,
        detective: 0,
        nurse: 0,
        civilian: 2
      };
    } else if (playerCount === 4) {
      return {
        mafia: 1,
        detective: 1,
        nurse: 0,
        civilian: 2
      };
    } else if (playerCount === 5) {
      return {
        mafia: 1,
        detective: 1,
        nurse: 1,
        civilian: 2
      };
    }
    
    // For 6+ players, use standard distribution
    let mafiaCount = Math.floor(playerCount / 3);
    if (mafiaCount < 1) mafiaCount = 1;
    
    return {
      mafia: mafiaCount,
      detective: 1,
      nurse: 1,
      civilian: playerCount - mafiaCount - 2
    };
  }

  assignRoles() {
    const roles = [];
    const config = this.roleConfig;
    const playerCount = this.players.length;

    // Add roles based on config
    for (let i = 0; i < config.mafia; i++) roles.push('mafia');
    for (let i = 0; i < config.detective; i++) roles.push('detective');
    for (let i = 0; i < config.nurse; i++) roles.push('nurse');
    for (let i = 0; i < config.civilian; i++) roles.push('civilian');

    // Ensure we have exactly the right number of roles
    // If we have too few, add civilians. If too many, remove extras.
    while (roles.length < playerCount) {
      roles.push('civilian');
    }
    while (roles.length > playerCount) {
      roles.pop();
    }

    // Shuffle roles
    for (let i = roles.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [roles[i], roles[j]] = [roles[j], roles[i]];
    }

    // Assign to players
    this.players.forEach((player, index) => {
      player.role = roles[index] || 'civilian';
      player.alive = true;
      player.protected = false;
    });
  }

  startNight() {
    this.phase = 'night';
    this.nightSubPhase = 'mafia'; // mafia, nurse, detective, complete
    this.nightActions = {};
    this.votes = {};
    this.mafiaVotes = {};
    this.mafiaVotesSubmitted = {};
    this.civilianGuesses = {}; // Reset civilian guesses for this night
    
    // Reset protection status
    this.players.forEach(p => p.protected = false);
  }

  getNightSubPhase() {
    return this.nightSubPhase || 'mafia';
  }

  setNightSubPhase(subPhase) {
    this.nightSubPhase = subPhase;
  }

  submitNightAction(socketId, action, targetId) {
    const player = this.getPlayer(socketId);
    if (!player || !player.alive) return false;

    // Mafia uses voting system instead of direct action
    if (action === 'mafia') {
      this.mafiaVotes[socketId] = targetId;
      return { success: true, type: 'vote' };
    }

    this.nightActions[socketId] = { action, targetId };
    return { success: true, type: 'action' };
  }

  submitMafiaVote(socketId, targetId) {
    const player = this.getPlayer(socketId);
    if (!player || !player.alive || player.role !== 'mafia') return false;

    const previousVote = this.mafiaVotes[socketId];
    this.mafiaVotes[socketId] = targetId;
    
    // If the vote changed, reset all submitted votes (mafia must agree on same target)
    if (previousVote !== targetId) {
      // Reset all submitted votes since someone changed their mind
      this.mafiaVotesSubmitted = {};
    }
    
    return true;
  }

  finalizeMafiaVote(socketId) {
    const player = this.getPlayer(socketId);
    if (!player || !player.alive || player.role !== 'mafia') return false;

    if (this.mafiaVotes[socketId]) {
      this.mafiaVotesSubmitted[socketId] = true;
      return true;
    }
    return false;
  }
  
  // Check if all mafia have selected the same target
  allMafiaAgreeOnTarget() {
    const aliveMafia = this.getAlivePlayers().filter(p => p.role === 'mafia');
    if (aliveMafia.length <= 1) return true; // Single mafia or no mafia
    
    // Get all votes
    const votes = aliveMafia.map(mafia => this.mafiaVotes[mafia.socketId]).filter(v => v);
    
    // Check if all votes are the same
    if (votes.length === 0) return false;
    if (votes.length !== aliveMafia.length) return false; // Not everyone has voted
    
    const firstVote = votes[0];
    return votes.every(vote => vote === firstVote);
  }

  getMafiaVotes() {
    const votes = {};
    const pendingVotes = {};
    Object.entries(this.mafiaVotes).forEach(([mafiaId, targetId]) => {
      const mafia = this.getPlayer(mafiaId);
      if (mafia) {
        const isSubmitted = this.mafiaVotesSubmitted[mafiaId] || false;
        if (!votes[targetId]) {
          votes[targetId] = { submitted: [], pending: [] };
        }
        if (isSubmitted) {
          votes[targetId].submitted.push({ id: mafiaId, name: mafia.name });
        } else {
          votes[targetId].pending.push({ id: mafiaId, name: mafia.name });
        }
      }
    });
    return votes;
  }

  allMafiaVotesComplete() {
    const aliveMafia = this.getAlivePlayers().filter(p => p.role === 'mafia');
    if (aliveMafia.length === 0) return true;
    if (aliveMafia.length === 1) return true; // Single mafia doesn't need voting
    
    // All mafia must have voted on the same target and submitted
    if (!this.allMafiaAgreeOnTarget()) return false;
    
    return aliveMafia.every(mafia => 
      this.mafiaVotes[mafia.socketId] && this.mafiaVotesSubmitted[mafia.socketId]
    );
  }

  resolveMafiaVote() {
    const aliveMafia = this.getAlivePlayers().filter(p => p.role === 'mafia');
    if (aliveMafia.length === 0) return null;
    if (aliveMafia.length === 1) {
      // Single mafia, use their vote directly
      const vote = this.mafiaVotes[aliveMafia[0].socketId];
      return vote || null;
    }

    // Multiple mafia - count votes
    const voteCounts = {};
    Object.values(this.mafiaVotes).forEach(targetId => {
      voteCounts[targetId] = (voteCounts[targetId] || 0) + 1;
    });

    // Find target(s) with most votes
    let maxVotes = 0;
    let topTargets = [];
    Object.entries(voteCounts).forEach(([targetId, count]) => {
      if (count > maxVotes) {
        maxVotes = count;
        topTargets = [targetId];
      } else if (count === maxVotes) {
        topTargets.push(targetId);
      }
    });

    // If tie, randomly pick one
    if (topTargets.length > 1) {
      return topTargets[Math.floor(Math.random() * topTargets.length)];
    }

    return topTargets[0] || null;
  }

  allNightActionsComplete() {
    // Check if current sub-phase is complete
    const subPhase = this.getNightSubPhase();
    
    if (subPhase === 'mafia') {
      return this.allMafiaVotesComplete();
    } else if (subPhase === 'nurse') {
      const aliveNurses = this.getAlivePlayers().filter(p => p.role === 'nurse');
      if (aliveNurses.length === 0) return true; // No nurse, skip
      return aliveNurses.every(nurse => this.nightActions[nurse.socketId]);
    } else if (subPhase === 'detective') {
      const aliveDetectives = this.getAlivePlayers().filter(p => p.role === 'detective');
      if (aliveDetectives.length === 0) return true; // No detective, skip
      return aliveDetectives.every(detective => this.nightActions[detective.socketId]);
    }
    
    return false;
  }

  resolveNight() {
    const results = {
      killed: null,
      investigated: null,
      protected: null,
      investigationResult: null
    };

    const alivePlayers = this.getAlivePlayers();

    // Process nurse protection
    const nurse = alivePlayers.find(p => p.role === 'nurse' && this.nightActions[p.socketId]);
    if (nurse) {
      const targetId = this.nightActions[nurse.socketId].targetId;
      const target = this.players.find(p => p.socketId === targetId);
      if (target) {
        target.protected = true;
        results.protected = { id: target.socketId, name: target.name };
      }
    }

    // Process mafia kill
    const mafia = alivePlayers.filter(p => p.role === 'mafia');
    if (mafia.length > 0) {
      // Resolve mafia vote
      const targetId = this.resolveMafiaVote();
      
      if (targetId) {
        const target = this.players.find(p => p.socketId === targetId);
        if (target) {
          if (!target.protected) {
            target.alive = false;
            results.killed = { id: target.socketId, name: target.name, role: target.role };
            console.log(`Mafia killed ${target.name} (${target.role})`);
          } else {
            results.protected = { id: target.socketId, name: target.name };
            console.log(`Mafia tried to kill ${target.name} but they were protected`);
          }
        } else {
          console.log(`Target ${targetId} not found in players`);
        }
      } else {
        console.log('No mafia target selected');
      }
    }

    // Process detective investigation
    const detective = alivePlayers.find(p => p.role === 'detective' && this.nightActions[p.socketId]);
    if (detective) {
      const targetId = this.nightActions[detective.socketId].targetId;
      const target = this.players.find(p => p.socketId === targetId);
      if (target) {
        results.investigated = { id: target.socketId, name: target.name };
        results.investigationResult = target.role === 'mafia';
      }
    }

    return results;
  }

  startDay() {
    // Save civilian guesses from the night that just ended
    this.saveCivilianGuessesForNight();
    
    this.phase = 'day';
    this.dayNumber++;
    this.votes = {};
    this.nightActions = {};
  }

  submitVote(socketId, targetId) {
    const player = this.getPlayer(socketId);
    if (!player || !player.alive) return false;

    this.votes[socketId] = targetId;
    return true;
  }

  getVoteCounts() {
    const counts = {};
    const alivePlayers = this.getAlivePlayers();
    
    alivePlayers.forEach(player => {
      counts[player.socketId] = 0;
    });

    Object.values(this.votes).forEach(targetId => {
      if (counts[targetId] !== undefined) {
        counts[targetId]++;
      }
    });

    return counts;
  }

  getVoters() {
    const voters = {};
    Object.entries(this.votes).forEach(([voterId, targetId]) => {
      const voter = this.getPlayer(voterId);
      if (voter) {
        if (!voters[targetId]) {
          voters[targetId] = [];
        }
        voters[targetId].push({ id: voterId, name: voter.name });
      }
    });
    return voters;
  }

  resolveVote() {
    const voteCounts = this.getVoteCounts();
    
    // Find player(s) with most votes
    let maxVotes = 0;
    let topTargets = [];

    Object.entries(voteCounts).forEach(([playerId, count]) => {
      if (count > maxVotes) {
        maxVotes = count;
        topTargets = [playerId];
      } else if (count === maxVotes && count > 0) {
        topTargets.push(playerId);
      }
    });

    // If there's a tie (multiple players with the same max votes), no one is eliminated
    if (topTargets.length > 1) {
      return {
        eliminated: null,
        voteCounts,
        voters: this.getVoters(),
        message: `Tie vote! ${topTargets.length} players tied with ${maxVotes} vote${maxVotes !== 1 ? 's' : ''}. No one is eliminated.`
      };
    }

    // Eliminate the player with the most votes (only if there's a clear winner)
    if (maxVotes > 0 && topTargets.length === 1) {
      const eliminatedId = topTargets[0];
      const eliminated = this.getPlayer(eliminatedId);
      if (eliminated) {
        eliminated.alive = false;
        return {
          eliminated: { id: eliminated.socketId, name: eliminated.name, role: eliminated.role },
          voteCounts,
          voters: this.getVoters()
        };
      }
    }

    // No votes cast
    return {
      eliminated: null,
      voteCounts,
      voters: this.getVoters(),
      message: 'No votes cast'
    };
  }

  submitCivilianGuess(socketId, mafiaGuess, detectiveGuess, nurseGuess) {
    const player = this.getPlayer(socketId);
    if (!player || !player.alive || player.role !== 'civilian') return false;

    this.civilianGuesses[socketId] = {
      playerName: player.name,
      mafia: mafiaGuess,
      detective: detectiveGuess,
      nurse: nurseGuess
    };
    return true;
  }

  getCivilianGuesses() {
    return this.civilianGuesses;
  }

  saveCivilianGuessesForNight() {
    // Save current night's guesses to history before starting day
    // Only save if there are guesses to save
    if (Object.keys(this.civilianGuesses).length === 0) {
      return;
    }
    
    const guessesCopy = {};
    Object.keys(this.civilianGuesses).forEach(socketId => {
      const guess = this.civilianGuesses[socketId];
      const player = this.getPlayer(socketId);
      if (player) {
        const mafiaPlayer = guess.mafia ? this.getPlayer(guess.mafia) : null;
        const detectivePlayer = guess.detective ? this.getPlayer(guess.detective) : null;
        const nursePlayer = guess.nurse ? this.getPlayer(guess.nurse) : null;
        
        guessesCopy[socketId] = {
          playerName: player.name,
          mafia: mafiaPlayer ? mafiaPlayer.name : null,
          detective: detectivePlayer ? detectivePlayer.name : null,
          nurse: nursePlayer ? nursePlayer.name : null
        };
      }
    });
    
    // Save with the current day number (the night before this day)
    // If dayNumber is 1, this is night 1 (before day 1)
    this.civilianGuessesHistory.push({
      night: this.dayNumber,
      guesses: guessesCopy
    });
    
    console.log('Saved civilian guesses for night', this.dayNumber, ':', guessesCopy);
  }

  getCivilianGuessesHistory() {
    return this.civilianGuessesHistory;
  }

  checkWinConditions() {
    const alivePlayers = this.getAlivePlayers();
    const mafia = alivePlayers.filter(p => p.role === 'mafia');
    const town = alivePlayers.filter(p => p.role !== 'mafia');

    // Mafia wins if they have parity or more
    if (mafia.length >= town.length) {
      return {
        gameOver: true,
        winner: 'mafia',
        message: 'Mafia wins!'
      };
    }

    // Town wins if all mafia are eliminated
    if (mafia.length === 0) {
      return {
        gameOver: true,
        winner: 'town',
        message: 'Town wins!'
      };
    }

    return { gameOver: false };
  }
}

module.exports = Game;

