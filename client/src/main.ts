import { NetworkManager } from "./net/NetworkManager";
import { Renderer } from "./game/Renderer";

const lobbyEl = document.getElementById("lobby")!;
const joinBtn = document.getElementById("join-btn")!;
const nameInput = document.getElementById("name-input") as HTMLInputElement;
const uiEl = document.getElementById("ui")!;
const scoreboardEl = document.getElementById("scoreboard")!;

const net = new NetworkManager();
const renderer = new Renderer();

joinBtn.addEventListener("click", async () => {
  const name = nameInput.value.trim() || "Anonymous";
  joinBtn.textContent = "Connecting...";
  joinBtn.setAttribute("disabled", "true");

  try {
    const room = await net.join(name);

    lobbyEl.style.display = "none";
    uiEl.style.display = "flex";
    scoreboardEl.style.display = "block";

    await renderer.init(room, room.sessionId);

    room.onLeave(() => {
      renderer.destroy();
      uiEl.style.display = "none";
      scoreboardEl.style.display = "none";
      lobbyEl.style.display = "flex";
      joinBtn.textContent = "Join Game";
      joinBtn.removeAttribute("disabled");
    });
  } catch (err) {
    console.error(err);
    joinBtn.textContent = "Join Game";
    joinBtn.removeAttribute("disabled");
    alert("Could not connect to server. Make sure the server is running.");
  }
});

// Allow pressing Enter to join
nameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") joinBtn.click();
});
