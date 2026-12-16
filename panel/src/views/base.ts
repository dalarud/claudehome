import { LitElement, html } from 'lit';
import '../components/ch-header';
import { getLayout, onLayout, type Layout } from '../data/layout';
import type { Actions, HomeState } from '../data/model';

export class View extends LitElement {
  static properties = {
    state: { attribute: false },
    actions: { attribute: false },
  };
  state!: HomeState;
  actions!: Actions;
  /** Familjens upplägg (rutor, favoriter, våningar, färger). Ritar om när det ändras. */
  protected layout: Layout = getLayout();
  private offLayout?: () => void;

  connectedCallback(): void {
    super.connectedCallback();
    this.layout = getLayout();
    this.offLayout = onLayout((l) => {
      this.layout = l;
      this.requestUpdate();
    });
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offLayout?.();
  }

  protected header(active: string) {
    const s = this.state;
    return html`<ch-header
      .active=${active}
      .now=${s.now}
      .outdoor=${s.outdoor}
      .alarm=${s.alarm}
      ?demo=${s.demo}
      .badge=${s.source === 'local' ? 'Fristående' : ''}
      ?connected=${s.connected}
      ?playing=${!!s.music?.now?.playing}
    ></ch-header>`;
  }
}
