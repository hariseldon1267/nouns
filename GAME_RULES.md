# Wordy Game - Project Overview

## Purpose

Wordy is a real-time multiplayer word game where players take turns creating words on a 5x5 grid, starting with a random 5-letter word in the middle row. Players select adjacent cells to form words, and the game ends when the grid is full.

## Core Gameplay

- Players take turns forming words on a 5x5 grid
- Words must be adjacent cells (minimum 2 letters)
- Words must exist in a 41,492-word dictionary
- Words cannot be reused or be the starting word
- Score = word length
- 90-second turn timer per player
- Game ends when grid is full

## Key Features

- Real-time multiplayer with Socket.io
- User authentication with Passport.js
- Turn-based gameplay with timers
- Word validation against dictionary database
- Score tracking and game end detection
- Pre-game lobby system with invites

## Project Type

Full-stack web application with real-time communication, suitable for deployment on cloud platforms (currently deployed on Render with MongoDB Atlas).
