import type { NetworkManager } from '../net/NetworkManager';
import { MAX_PLAYERS } from '../net/netConfig';
import type { VoiceChat } from '../net/VoiceChat';

/**
 * Multiplayer menu (K): host a game (with your code, an invite link and a
 * public/private switch) or join one (type a code, or pick a public game).
 */
export class MultiplayerMenu {
  private readonly el: HTMLElement;
  isOpen = false;
  private tab: 'host' | 'join' = 'host';
  private wantPublic = false;
  private copied = '';
  private busy = false;

  constructor(private readonly net: NetworkManager, private readonly voice: VoiceChat, private readonly onClose: () => void) {
    this.el = document.getElementById('multiplayer')!;
    this.el.addEventListener('click', (e) => void this.click(e));
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.target as HTMLElement).id === 'mp-code') void this.joinTyped();
    });
    window.addEventListener('keydown', (e) => {
      if (this.isOpen && e.code === 'Escape') this.close();
    });
    net.onSession.add(() => this.isOpen && this.refresh());
    voice.onChange.add(() => this.isOpen && this.refresh());
    net.lobby.onChange.add(() => this.isOpen && this.tab === 'join' && this.refreshGames());
  }

  open(tab?: 'host' | 'join'): void {
    this.isOpen = true;
    this.tab = tab ?? (this.net.role === 'guest' ? 'join' : 'host');
    this.copied = '';
    this.render();
    this.el.classList.add('show');
    this.net.lobby.browse(this.tab === 'join');
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('show');
    this.net.lobby.browse(false);
    this.onClose();
  }

  private async click(e: MouseEvent): Promise<void> {
    const t = e.target as HTMLElement;
    if (t.id === 'multiplayer' || t.closest('#mp-close')) { this.close(); return; }
    const tab = t.closest<HTMLElement>('[data-tab]');
    if (tab) {
      this.tab = tab.dataset.tab as 'host' | 'join';
      this.net.lobby.browse(this.tab === 'join');
      this.render();
      return;
    }
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    const net = this.net;
    switch (act) {
      case 'vis': {
        const pub = t.closest<HTMLElement>('[data-pub]')?.dataset.pub === '1';
        this.wantPublic = pub;
        if (net.role === 'host') net.setPublic(pub);
        this.render();
        break;
      }
      case 'host':
        if (this.busy) return;
        this.busy = true;
        this.render();
        await net.host(this.wantPublic);
        this.busy = false;
        this.render();
        break;
      case 'leave':
        net.leave();
        this.render();
        break;
      case 'copy-code':
      case 'copy-link': {
        const text = act === 'copy-code' ? net.code ?? '' : net.invite;
        try { await navigator.clipboard.writeText(text); this.copied = act; } catch { this.copied = ''; }
        this.render();
        break;
      }
      case 'voice-join':
        await this.voice.join();
        break;
      case 'voice-leave':
        this.voice.leave();
        break;
      case 'voice-mic':
        await this.voice.startMic();
        break;
      case 'voice-muteall':
        this.voice.setMuteAll(!this.voice.muteAll);
        break;
      case 'voice-selfmute':
        this.voice.setMicMuted(!this.voice.micMuted);
        break;
      case 'voice-near':
        this.voice.setNearby(t.closest<HTMLElement>('[data-near]')?.dataset.near === '1');
        break;
      case 'voice-mute': {
        const id = t.closest<HTMLElement>('[data-id]')?.dataset.id;
        if (id) this.voice.toggleMute(id);
        break;
      }
      case 'join':
        await this.joinTyped();
        break;
      case 'join-public': {
        const code = t.closest<HTMLElement>('[data-code]')?.dataset.code;
        if (code) await this.joinCode(code);
        break;
      }
    }
  }

  private async joinTyped(): Promise<void> {
    const input = this.el.querySelector<HTMLInputElement>('#mp-code');
    if (input) await this.joinCode(input.value);
  }

  private async joinCode(code: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    await this.net.join(code);
    this.busy = false;
    this.render();
  }

  /** Re-render, keeping whatever is typed in the code box. */
  private refresh(): void {
    const typed = this.el.querySelector<HTMLInputElement>('#mp-code')?.value ?? '';
    const focused = document.activeElement?.id === 'mp-code';
    this.render();
    const input = this.el.querySelector<HTMLInputElement>('#mp-code');
    if (input) { input.value = typed; if (focused) input.focus(); }
  }

  private refreshGames(): void {
    const box = this.el.querySelector('#mp-games');
    if (box) box.innerHTML = this.gamesHtml();
  }

  private render(): void {
    const net = this.net;
    const role = net.role;
    const status = role === 'solo'
      ? '🏠 Playing solo'
      : role === 'host'
        ? `👑 Hosting <b>${esc(net.code ?? '')}</b> · ${net.isPublic ? '🌍 Public' : '🔒 Private'}`
        : net.status === 'online' ? `🎮 In <b>${esc(net.code ?? '')}</b>` : `⏳ Looking for <b>${esc(net.code ?? '')}</b>…`;
    const problem = net.problem ? `<div class="mp-problem">⚠️ ${esc(net.problem)}</div>` : '';
    this.el.innerHTML = `
      <div class="menu-card mp-card">
        <div class="store-head">
          <h2>🌐 Multiplayer</h2>
          <div class="mp-status">${status}</div>
          <button class="ghost" id="mp-close">Close (K)</button>
        </div>
        <div class="store-tabs">
          <span class="chip ${this.tab === 'host' ? 'on' : ''}" data-tab="host">👑 Host a game</span>
          <span class="chip ${this.tab === 'join' ? 'on' : ''}" data-tab="join">🚪 Join a game</span>
        </div>
        ${problem}
        <div class="mp-body">${this.tab === 'host' ? this.hostHtml() : this.joinHtml()}</div>
        <div class="store-foot">Up to ${MAX_PLAYERS} hamsters per game. The host's world is the one everyone plays in (rats, items, day and night); your own progress and stash stay yours.</div>
      </div>`;
  }

  private visHtml(pub: boolean): string {
    return `<div class="mp-vis">
      <button class="mp-toggle ${!pub ? 'on' : ''}" data-act="vis" data-pub="0">🔒 Private<small>Only people with your code can join</small></button>
      <button class="mp-toggle ${pub ? 'on' : ''}" data-act="vis" data-pub="1">🌍 Public<small>Anyone can find it in the list and join</small></button>
    </div>`;
  }

  private hostHtml(): string {
    const net = this.net;
    if (net.role === 'host') {
      return `
        <div class="mp-codebox">
          <div class="mp-label">Your game code</div>
          <div class="mp-code">${esc(net.code ?? '')}</div>
          <div class="mp-row">
            <button data-act="copy-code">${this.copied === 'copy-code' ? '✅ Copied!' : '📋 Copy code'}</button>
            <button class="ghost" data-act="copy-link">${this.copied === 'copy-link' ? '✅ Copied!' : '🔗 Copy invite link'}</button>
          </div>
        </div>
        ${this.visHtml(net.isPublic)}
        ${this.playersHtml()}
        ${this.voiceHtml()}
        <div class="mp-row end"><button class="ghost danger" data-act="leave">Stop hosting</button></div>`;
    }
    if (net.role === 'guest') {
      return `<p class="mp-note">You're in someone else's game. Leave it first if you want to host your own.</p>
        ${this.playersHtml()}
        ${this.voiceHtml()}
        <div class="mp-row end"><button class="ghost danger" data-act="leave">Leave game</button></div>`;
    }
    return `
      <p class="mp-note">Start a game in <b>your</b> world and invite friends. You'll get a code to share.</p>
      ${this.visHtml(this.wantPublic)}
      <div class="mp-row"><button data-act="host" ${this.busy ? 'disabled' : ''}>${this.busy ? '⏳ Starting…' : '👑 Start hosting'}</button></div>`;
  }

  private joinHtml(): string {
    const net = this.net;
    const inGame = net.role === 'guest'
      ? `${this.playersHtml()}${this.voiceHtml()}<div class="mp-row end"><button class="ghost danger" data-act="leave">Leave game</button></div>`
      : '';
    return `
      ${inGame}
      <div class="mp-label">Have a code?</div>
      <div class="mp-row">
        <input id="mp-code" placeholder="K7P" maxlength="3" style="text-transform:uppercase;letter-spacing:.2em" autocomplete="off" spellcheck="false" />
        <button data-act="join" ${this.busy ? 'disabled' : ''}>${this.busy ? '⏳ Joining…' : 'Join'}</button>
      </div>
      <div class="mp-label">Public games</div>
      <div id="mp-games" class="mp-games">${this.gamesHtml()}</div>`;
  }

  private gamesHtml(): string {
    const games = this.net.lobby.list().filter((g) => g.code !== this.net.code);
    if (!games.length) return '<div class="mp-empty">🔎 Looking for public games… (none yet — they show up here when someone hosts publicly)</div>';
    return games.map((g) => `
      <div class="mp-game">
        <div class="mp-game-name">${esc(g.host)}'s game <span class="si-tag">${esc(g.code)}</span></div>
        <div class="mp-game-info">${g.where ? esc(g.where) + ' · ' : ''}🐹 ${g.players}/${g.max}</div>
        <button data-act="join-public" data-code="${esc(g.code)}" ${g.players >= g.max || this.busy ? 'disabled' : ''}>${g.players >= g.max ? 'Full' : 'Join'}</button>
      </div>`).join('');
  }

  private playersHtml(): string {
    const list = this.net.players();
    return `<div class="mp-label">Players (${list.length}/${MAX_PLAYERS})</div>
      <div class="mp-players">${list.map((p) => this.playerHtml(p)).join('')}</div>`;
  }

  private playerHtml(p: { id: string; name: string; host: boolean; you: boolean }): string {
    const v = this.voice;
    const inVoice = p.you ? v.enabled : v.inVoice(p.id);
    const talking = p.you ? v.speaking : v.isSpeaking(p.id);
    const mic = inVoice ? (p.you && v.micDenied ? ' 🎧' : ' 🎙️') : '';
    const mute = !p.you && inVoice && v.enabled
      ? `<button class="ghost mp-mute ${v.isMuted(p.id) ? 'on' : ''}" data-act="voice-mute" data-id="${esc(p.id)}" title="Mute or unmute them, just for you (stays muted if they rejoin)">${v.isMuted(p.id) ? '🔇 Muted' : '🔈 Mute'}</button>`
      : '';
    return `<div class="mp-player ${talking ? 'talking' : ''}">${p.host ? '👑' : '🐹'} ${esc(p.name)}${p.you ? ' <small>(you)</small>' : ''}${mic}${mute}</div>`;
  }

  /** Voice chat (every multiplayer game). */
  private voiceHtml(): string {
    const net = this.net, v = this.voice;
    if (net.role === 'solo') return '';
    let body: string;
    if (!v.allowed) {
      body = `<p class="mp-note">⏳ Voice chat starts once you're connected.</p>`;
    } else if (!v.enabled) {
      body = `<p class="mp-note">⏳ Starting voice chat…</p>`;
    } else {
      const micNote = v.hasMic
        ? `<p class="mp-note">🎙️ Your mic is on: everyone in voice can hear you (no buttons to hold).${net.isPublic ? ' This is a <b>public</b> game, so anyone can join: only talk to people you trust.' : ''}</p>`
        : v.busy ? '<p class="mp-note">⏳ Allow the microphone when your browser asks, and you\'re talking.</p>'
          : v.micDenied ? '<p class="mp-note">🎧 Your microphone is blocked, so you can listen but not talk. Allow it with the 🔒 icon in the address bar, then press <b>Allow microphone</b>.</p>'
            : '<p class="mp-note">🎧 Listening.</p>';
      body = `<div class="mp-row">
          <button class="mp-muteall ${v.muteAll ? 'on' : ''}" data-act="voice-muteall">${v.muteAll ? '🔈 Unmute everyone' : '🔇 Mute everyone'}</button>
          ${v.hasMic ? `<button class="ghost ${v.micMuted ? 'mp-mute on' : ''}" data-act="voice-selfmute">${v.micMuted ? '🎙️ Unmute my mic' : '🤐 Mute my mic'}</button>`
            : v.micDenied ? `<button class="ghost" data-act="voice-mic">🎙️ Allow microphone</button>` : ''}
        </div>
        <p class="mp-note">Mute one player with the 🔈 button next to their name above. Press <b>0</b> in the game to mute or unmute everyone.</p>
        ${micNote}
        <div class="mp-vis">
          <button class="mp-toggle ${v.nearby ? 'on' : ''}" data-act="voice-near" data-near="1">📍 Nearby<small>Hear hamsters close to you, from where they are</small></button>
          <button class="mp-toggle ${!v.nearby ? 'on' : ''}" data-act="voice-near" data-near="0">🌍 Everyone<small>Hear everyone, wherever they are</small></button>
        </div>`;
    }
    return `<div class="mp-label">Voice chat</div><div class="mp-voice">${body}</div>`;
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
