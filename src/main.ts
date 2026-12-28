import './style.css';
import { Game } from './game/Game';

const container = document.getElementById('app');
if (!container) throw new Error('#app container missing');

const game = new Game(container);
game.start();

// Handy for poking at state from the dev console.
(window as unknown as { game: Game }).game = game;
