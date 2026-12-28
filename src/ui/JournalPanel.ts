import { JOURNAL, type Journal, type JournalCategory } from '../game/Journal';

/** The field guide: everything discovered so far, with hints for the rest. */
export class JournalPanel {
  private readonly el: HTMLElement;
  isOpen = false;

  constructor(private readonly journal: Journal, private readonly onClose: () => void) {
    this.el = document.getElementById('journal')!;
    this.el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).id === 'journal' || (e.target as HTMLElement).id === 'jr-close') this.close();
    });
  }

  open(): void {
    const { found, total } = this.journal.progress;
    const cats: JournalCategory[] = ['Critters', 'Fungi', 'Plants', 'Treasures'];
    this.el.innerHTML = `
      <div class="menu-card journal-card">
        <div class="journal-head">
          <h2>📖 Field Journal</h2>
          <div class="progress"><div style="width:${(found / total) * 100}%"></div></div>
          <span>${found} / ${total} discovered</span>
          <button class="ghost" id="jr-close">Close (J)</button>
        </div>
        ${cats.map((c) => `
          <h3>${c}</h3>
          <div class="entries">
            ${JOURNAL.filter((e) => e.category === c).map((e) => {
              const has = this.journal.has(e.id);
              return `<div class="entry ${has ? '' : 'unknown'}">
                <div class="icon">${has ? e.icon : '?'}</div>
                <div><b>${has ? e.name : '???'}</b><p>${has ? e.note : e.hint}</p></div>
              </div>`;
            }).join('')}
          </div>`).join('')}
      </div>`;
    this.isOpen = true;
    this.el.classList.add('show');
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('show');
    this.onClose();
  }
}
