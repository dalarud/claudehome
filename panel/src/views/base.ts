import { LitElement, html } from 'lit';
import '../components/ch-header';
import type { Actions, HomeState } from '../data/model';

export class View extends LitElement {
  static properties = {
    state: { attribute: false },
    actions: { attribute: false },
  };
  state!: HomeState;
  actions!: Actions;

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
    ></ch-header>`;
  }
}
