// ── Rules / How-to-Play modal ─────────────────────────────────────────────────
// Self-contained: creates its own DOM, CSS, and event listeners.

const CSS = /* css */ `
#rules-modal {
  position: fixed;
  inset: 0;
  display: none;
  align-items: flex-start;
  justify-content: center;
  z-index: 300;
  background: rgba(0,0,0,0.88);
  overflow-y: auto;
  padding: 32px 16px 48px;
}
#rules-modal.open { display: flex; }
#rules-content {
  background: #0f172a;
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 14px;
  padding: 28px 32px 32px;
  max-width: 700px;
  width: 100%;
  color: #fff;
  position: relative;
}
#rules-content h2 {
  font-size: 1.2rem;
  letter-spacing: 3px;
  text-transform: uppercase;
  margin-bottom: 24px;
  color: rgba(255,255,255,0.9);
}
#rules-close {
  position: absolute;
  top: 18px; right: 20px;
  background: none; border: none;
  color: rgba(255,255,255,0.35);
  font-size: 1.5rem;
  cursor: pointer;
  line-height: 1;
  padding: 2px 6px;
  border-radius: 4px;
  transition: color 0.15s;
}
#rules-close:hover { color: #fff; }
.rules-section { margin-top: 28px; }
.rules-section h3 {
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 2.5px;
  color: rgba(255,255,255,0.35);
  margin-bottom: 14px;
  padding-bottom: 7px;
  border-bottom: 1px solid rgba(255,255,255,0.07);
}
.ctrl-grid {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 8px 18px;
  font-size: 0.85rem;
  align-items: center;
}
.ctrl-grid .cv { color: rgba(255,255,255,0.6); line-height: 1.4; }
.key {
  display: inline-block;
  background: rgba(255,255,255,0.07);
  border: 1px solid rgba(255,255,255,0.15);
  border-bottom-width: 2px;
  border-radius: 5px;
  padding: 2px 9px;
  font-family: monospace;
  font-size: 0.78rem;
  color: rgba(255,255,255,0.75);
  white-space: nowrap;
}
.diagram-row {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
}
.diagram-card {
  flex: 1;
  min-width: 200px;
  background: rgba(255,255,255,0.025);
  border: 1px solid rgba(255,255,255,0.07);
  border-radius: 10px;
  padding: 16px 12px 12px;
  text-align: center;
}
.diagram-card svg { display: block; margin: 0 auto; }
.diagram-card p {
  margin-top: 10px;
  font-size: 0.8rem;
  color: rgba(255,255,255,0.5);
  line-height: 1.5;
}
.diagram-card p strong { color: rgba(255,255,255,0.8); }
.c-green { color: #4ade80; }
.c-red   { color: #f87171; }
.c-gold  { color: #fbbf24; }
.c-blue  { color: #60a5fa; }
.tip {
  margin-top: 10px;
  padding: 9px 14px;
  border-radius: 7px;
  background: rgba(255,255,255,0.03);
  border: 1px solid rgba(255,255,255,0.06);
  font-size: 0.8rem;
  color: rgba(255,255,255,0.45);
  line-height: 1.6;
}
`;

// ── SVG diagrams ──────────────────────────────────────────────────────────────

const SVG_FLANK = `
<svg viewBox="0 0 200 150" width="190" height="143">
  <defs>
    <marker id="m-atk" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
      <polygon points="0,0 0,7 7,3.5" fill="#60a5fa" opacity="0.85"/>
    </marker>
  </defs>
  <!-- Capture zone cone (120° arc behind enemy) -->
  <path d="M 115,75 L 83,19 A 65,65 0 0,0 83,131 Z"
        fill="rgba(74,222,128,0.1)" stroke="#4ade80" stroke-width="1.2" stroke-dasharray="4,3"/>
  <text x="55" y="67" fill="#4ade80" font-size="8.5" font-family="monospace" text-anchor="middle" opacity="0.85">FLANK</text>
  <text x="55" y="78" fill="#4ade80" font-size="8.5" font-family="monospace" text-anchor="middle" opacity="0.85">ZONE</text>
  <text x="55" y="89" fill="#4ade80" font-size="7.5" font-family="monospace" text-anchor="middle" opacity="0.6">120°</text>
  <!-- Enemy boid (red), facing right -->
  <g transform="translate(115,75)">
    <circle r="13" fill="rgba(239,68,68,0.12)"/>
    <polygon points="11,0 -6,-5 -6,5" fill="#f87171" stroke="#dc2626" stroke-width="1"/>
  </g>
  <text x="134" y="66" fill="#f87171" font-size="8" font-family="sans-serif" opacity="0.6">enemy &#8594;</text>
  <!-- Attacker 1 (blue), approaching from directly behind -->
  <g transform="translate(18,75)">
    <polygon points="11,0 -6,-5 -6,5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1"/>
  </g>
  <path d="M 30,75 L 96,75" stroke="#60a5fa" stroke-width="1.4"
        stroke-dasharray="4,3" fill="none" marker-end="url(#m-atk)"/>
  <!-- Attacker 2 (blue), approaching from the upper flank (side) -->
  <g transform="translate(16,16) rotate(34)">
    <polygon points="11,0 -6,-5 -6,5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1" opacity="0.75"/>
  </g>
  <path d="M 28,22 Q 58,42 87,58" stroke="#60a5fa" stroke-width="1.4"
        stroke-dasharray="4,3" fill="none" marker-end="url(#m-atk)" opacity="0.75"/>
</svg>`;

const SVG_HEADON = `
<svg viewBox="0 0 200 150" width="190" height="143">
  <defs>
    <marker id="m-b" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
      <polygon points="0,0 0,6 6,3" fill="#60a5fa"/>
    </marker>
    <marker id="m-r" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
      <polygon points="0,0 0,6 6,3" fill="#f87171"/>
    </marker>
  </defs>
  <g transform="translate(42,75)">
    <polygon points="11,0 -6,-5 -6,5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1"/>
  </g>
  <line x1="55" y1="75" x2="79" y2="75" stroke="#60a5fa" stroke-width="1.4" marker-end="url(#m-b)"/>
  <g transform="translate(158,75) rotate(180)">
    <polygon points="11,0 -6,-5 -6,5" fill="#f87171" stroke="#dc2626" stroke-width="1"/>
  </g>
  <line x1="145" y1="75" x2="121" y2="75" stroke="#f87171" stroke-width="1.4" marker-end="url(#m-r)"/>
  <circle cx="100" cy="75" r="17" fill="rgba(251,146,60,0.13)" stroke="#fb923c" stroke-width="1.3"/>
  <line x1="90" y1="65" x2="110" y2="85" stroke="#fb923c" stroke-width="2.5" stroke-linecap="round"/>
  <line x1="110" y1="65" x2="90" y2="85" stroke="#fb923c" stroke-width="2.5" stroke-linecap="round"/>
  <text x="42" y="56" fill="#60a5fa" font-size="8" font-family="sans-serif" text-anchor="middle" opacity="0.6">you</text>
  <text x="158" y="56" fill="#f87171" font-size="8" font-family="sans-serif" text-anchor="middle" opacity="0.6">enemy</text>
  <text x="100" y="112" fill="#fb923c" font-size="9" font-family="monospace" text-anchor="middle">BOTH DESTROYED</text>
</svg>`;

const SVG_LASSO = `
<svg viewBox="0 0 180 118" width="170" height="111">
  <path d="M 42,38 Q 65,18 100,28 Q 127,34 124,67 Q 120,90 92,92 Q 60,95 42,72 Q 28,55 42,38 Z"
        fill="rgba(96,165,250,0.07)" stroke="#60a5fa" stroke-width="1.5" stroke-dasharray="4,2"/>
  <circle cx="62" cy="56" r="5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1.5"/>
  <circle cx="88" cy="42" r="5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1.5"/>
  <circle cx="80" cy="73" r="5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1.5"/>
  <circle cx="107" cy="61" r="5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1.5"/>
  <circle cx="150" cy="40" r="5" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.25)" stroke-width="1.5"/>
  <circle cx="152" cy="76" r="5" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.25)" stroke-width="1.5"/>
  <circle cx="40" cy="37" r="3" fill="rgba(255,255,255,0.5)"/>
  <text x="90" y="111" text-anchor="middle" fill="rgba(255,255,255,0.2)" font-size="8" font-family="monospace">drag to draw any shape</text>
</svg>`;

const SVG_RECT = `
<svg viewBox="0 0 180 118" width="170" height="111">
  <rect x="35" y="24" width="98" height="74"
        fill="rgba(96,165,250,0.07)" stroke="#60a5fa" stroke-width="1.5" stroke-dasharray="4,2" rx="2"/>
  <rect x="128" y="93" width="8" height="8" rx="1" fill="rgba(96,165,250,0.5)" stroke="#60a5fa" stroke-width="1"/>
  <circle cx="62" cy="56" r="5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1.5"/>
  <circle cx="88" cy="42" r="5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1.5"/>
  <circle cx="80" cy="73" r="5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1.5"/>
  <circle cx="107" cy="61" r="5" fill="#60a5fa" stroke="#3b82f6" stroke-width="1.5"/>
  <circle cx="150" cy="40" r="5" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.25)" stroke-width="1.5"/>
  <circle cx="152" cy="76" r="5" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.25)" stroke-width="1.5"/>
  <text x="90" y="111" text-anchor="middle" fill="rgba(255,255,255,0.2)" font-size="8" font-family="monospace">drag to define a box</text>
</svg>`;

// ── Modal HTML ────────────────────────────────────────────────────────────────

const HTML = `
<div id="rules-content">
  <h2>How to Play</h2>
  <button id="rules-close" title="Close">&times;</button>

  <div class="rules-section">
    <h3>Controls</h3>
    <div class="ctrl-grid">
      <span class="key">Left Click (hold)</span>
      <span class="cv">Attract your entire flock toward the cursor</span>

      <span class="key">Right Drag</span>
      <span class="cv">Draw a selection around specific boids (Lasso or Rect mode)</span>

      <span class="key">Left Click <em style="font-style:normal;opacity:.5">after select</em></span>
      <span class="cv">Move <em>only</em> the selected boids &mdash; clears selection after</span>

      <span class="key">S</span>
      <span class="cv">Toggle selection mode between <strong>Lasso</strong> (free-draw) and <strong>Rect</strong> (box)</span>

      <span class="key">Space</span>
      <span class="cv">Boost &mdash; 1.8&times; speed with <span class="c-gold">gold outline</span>; drains the stamina gauge (bottom-right)</span>
    </div>
  </div>

  <div class="rules-section">
    <h3>Combat</h3>
    <div class="diagram-row">
      <div class="diagram-card">
        ${SVG_FLANK}
        <p>Enter the <strong>rear arc</strong> to <span class="c-green">capture</span> &mdash; approaching from the <strong>side</strong> works too (120° zone)</p>
      </div>
      <div class="diagram-card">
        ${SVG_HEADON}
        <p><strong>Head-on collision</strong> &mdash; both boids <span class="c-red">destroyed</span>. Avoid direct frontal charges</p>
      </div>
    </div>
    <div class="tip">
      <span class="c-gold">Tip:</span> Boost (<span class="key" style="font-size:0.7rem">Space</span>) while flanking to close the gap faster &mdash; but don&rsquo;t run out of stamina mid-fight.
    </div>
  </div>

  <div class="rules-section">
    <h3>Selecting Boids &nbsp;<span style="font-weight:normal;opacity:.4;font-size:0.7rem;letter-spacing:1px">RIGHT CLICK + DRAG</span></h3>
    <p style="font-size:0.83rem;color:rgba(255,255,255,0.45);margin-bottom:14px;line-height:1.6;">
      Select a subset of your flock, then <span class="key" style="font-size:0.75rem">Left Click</span> anywhere to send <em>only those boids</em> there &mdash; great for flanking maneuvers while the rest holds position.
      Press <span class="key" style="font-size:0.75rem">S</span> to switch modes.
    </p>
    <div class="diagram-row">
      <div class="diagram-card">
        ${SVG_LASSO}
        <p><span class="key" style="font-size:0.75rem">S</span> <strong>Lasso</strong> &mdash; free-draw any shape around your boids</p>
      </div>
      <div class="diagram-card">
        ${SVG_RECT}
        <p><span class="key" style="font-size:0.75rem">S</span> <strong>Rect</strong> &mdash; drag a bounding box for precise rows</p>
      </div>
    </div>
  </div>
</div>
`;

// ── Public API ────────────────────────────────────────────────────────────────

/** Call once at startup. Creates the modal DOM and binds events. */
export function initRulesModal(openBtn: HTMLElement): void {
  // Inject CSS
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);

  // Create modal container
  const modal = document.createElement("div");
  modal.id = "rules-modal";
  modal.innerHTML = HTML;
  document.body.appendChild(modal);

  const closeBtn = modal.querySelector("#rules-close")!;

  const open  = () => modal.classList.add("open");
  const close = () => modal.classList.remove("open");

  openBtn.addEventListener("click", open);
  closeBtn.addEventListener("click", close);
  modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
}
