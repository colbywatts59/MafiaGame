# Mafia Game - Web Application

A web-based version of the classic Mafia party game that can be played on mobile devices. Players join via URL on their phones, and the host controls the game from a computer.

## Features

- **Mobile-friendly**: Players can join and play from their phones
- **Real-time updates**: WebSocket-based communication for instant game state updates
- **Role-based gameplay**: Mafia, Detective, Nurse, and civilian roles
- **Visual voting**: Real-time vote counting with graphical display
- **Host controls**: Manual control over game phases and voting
- **Local network play**: Perfect for playing with family and friends on the same WiFi

## Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start the server:**
   ```bash
   npm start
   ```

3. **Access the game:**
   - The server will display the local IP address and URLs in the console
   - **Host**: Open `http://YOUR_IP:3000/host` on your computer
   - **Players**: Open `http://YOUR_IP:3000` on their phones

## How to Play

1. **Host Setup:**
   - Open the host page on your computer
   - Share the game URL with players (displayed at the top of the host page)

2. **Player Join:**
   - Players visit the URL on their phones
   - Enter their name and join the lobby

3. **Start Game:**
   - Host configures roles (Mafia, Detective, Nurse, civilians)
   - Click "Start Game" when all players have joined

4. **Gameplay:**
   - **Day Phase**: Players discuss and vote to eliminate a suspect
   - **Night Phase**: Host triggers night phase
     - Mafia chooses someone to kill
     - Detective investigates a player
     - Nurse protects a player
   - Results are shown after night phase
   - Game continues until Mafia or Town wins

## Game Rules

- **Mafia wins** when they have equal or more players than the town
- **Town wins** when all Mafia members are eliminated
- Players can vote during the day phase
- Host controls when voting ends and when night phase begins
- Dead players can observe but cannot participate

## Technology Stack

- **Backend**: Node.js with Express and Socket.io
- **Frontend**: HTML, CSS, JavaScript
- **Real-time**: WebSocket communication via Socket.io

## Development

For development with auto-reload:
```bash
npm run dev
```

## Requirements

- Node.js (v14 or higher)
- All devices must be on the same local network

