import { NetworkManager } from "./net/NetworkManager";
import { Renderer } from "./game/Renderer";
import { HomeAnimation } from "./game/HomeAnimation";
import { initRulesModal } from "./ui/RulesModal";

const lobbyEl = document.getElementById("lobby")!;
const joinBtn = document.getElementById("join-btn")!;
const nameInput = document.getElementById("name-input") as HTMLInputElement;
const uiEl = document.getElementById("ui")!;
const scoreboardEl = document.getElementById("scoreboard")!;
const modeHintEl = document.getElementById("mode-hint")!;
const gameOverEl = document.getElementById("game-over")!;
const gameOverTitle = document.getElementById("game-over-title")!;
const gameOverSub = document.getElementById("game-over-sub")!;
const gameOverBtn = document.getElementById("game-over-btn")!;
const gameKeepBtn = document.getElementById("game-keep-btn")! as HTMLButtonElement;
const lobbyCanvasWrap = document.getElementById("lobby-canvas-wrap")!;

const net = new NetworkManager();
let renderer: Renderer | null = null;
let homeAnim: HomeAnimation | null = null;

// ── Home animation ────────────────────────────────────────────────────────────

async function startHomeAnimation() {
  if (homeAnim) return;
  homeAnim = new HomeAnimation();
  await homeAnim.init(lobbyCanvasWrap);
}

function stopHomeAnimation() {
  homeAnim?.destroy();
  homeAnim = null;
  lobbyCanvasWrap.innerHTML = "";
}

// ── Game flow ─────────────────────────────────────────────────────────────────

function showLobby() {
  lobbyEl.style.display = "flex";
  lobbyCanvasWrap.style.display = "block";
  uiEl.style.display = "none";
  scoreboardEl.style.display = "none";
  modeHintEl.style.display = "block";
  gameOverEl.style.display = "none";
  joinBtn.textContent = "Join Game";
  joinBtn.removeAttribute("disabled");
  startHomeAnimation();
}

function showGame() {
  lobbyEl.style.display = "none";
  lobbyCanvasWrap.style.display = "none";
  uiEl.style.display = "flex";
  scoreboardEl.style.display = "block";
  modeHintEl.style.display = "block";
  gameOverEl.style.display = "none";
  stopHomeAnimation();
}

function showGameOver(won: boolean, message: string) {
  gameOverTitle.textContent = won ? "VICTORY" : "DEFEATED";
  gameOverTitle.style.color = won ? "#4ade80" : "#f87171";
  gameOverSub.textContent = message;
  gameOverEl.style.display = "flex";
  modeHintEl.style.display = "none";
  gameKeepBtn.style.display = won ? "inline-block" : "none";
}

// ── Join ──────────────────────────────────────────────────────────────────────

joinBtn.addEventListener("click", async () => {
  const name = nameInput.value.trim() || "Anonymous";
  joinBtn.textContent = "Connecting...";
  joinBtn.setAttribute("disabled", "true");

  try {
    const room = await net.join(name);

    showGame();
    renderer = new Renderer();
    await renderer.init(room, room.sessionId);

    let gameEnded = false;

    // Check for game-over conditions each state change
    room.onStateChange((state) => {
      if (gameEnded) return;

      const me = state.players.get(room.sessionId);
      if (!me) return;

      // Lose: all my boids are gone
      if (me.boidCount <= 0) {
        gameEnded = true;
        showGameOver(false, `Final score: ${me.score}`);
        return;
      }

      // Win: no other player (human or bot) has any boids left
      let otherBoidsAlive = false;
      for (const [id, player] of state.players.entries()) {
        if (id === room.sessionId) continue;
        if (player.boidCount > 0) { otherBoidsAlive = true; break; }
      }
      if (!otherBoidsAlive) {
        gameEnded = true;
        showGameOver(true, `You conquered with ${me.boidCount} boids!`);
      }
    });

    room.onLeave(() => {
      renderer?.destroy();
      renderer = null;
      if (!gameEnded) showLobby();
    });
  } catch (err) {
    console.error(err);
    joinBtn.textContent = "Join Game";
    joinBtn.removeAttribute("disabled");
    alert("Could not connect to server. Make sure the server is running.");
  }
});

// ── Game-over → back to menu ──────────────────────────────────────────────────

gameOverBtn.addEventListener("click", () => {
  renderer?.destroy();
  renderer = null;
  net.leave();
  showLobby();
});

gameKeepBtn.addEventListener("click", () => {
  gameOverEl.style.display = "none";
  modeHintEl.style.display = "block";
});

// ── Enter to join ─────────────────────────────────────────────────────────────

nameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") joinBtn.click();
});

// ── Start ─────────────────────────────────────────────────────────────────────

initRulesModal(document.getElementById("rules-btn")!);
showLobby();
