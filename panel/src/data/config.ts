// Panelens konfiguration (public/config.json). Inga hemligheter här.

export interface RoomConfig {
  key: string;
  name: string;
  temperature?: string;
  humidity?: string;
  lights?: string[];
  media?: string;
  climate?: string;
  presence?: string;
  warmBelow?: number;
  targetHelper?: string;
}

export interface PanelConfig {
  /** Förbrukning och förslag från värmestyrningen. */
  usage?: string;
  hassUrl?: string;
  language?: string;
  name?: string;
  outdoor?: string;
  alarm?: string;
  plan?: string;
  journal?: string;
  brief?: string;
  heatMode?: string;
  sceneSelect?: string;
  conversationAgent?: string;
  calendar?: string;
  shopping?: string;
  permissions?: { entity: string; name: string }[];
  home?: {
    heatRooms?: string[];
    lights?: string[];
    now?: { entity: string; name: string; note?: string }[];
  };
  rooms?: RoomConfig[];
  machines?: { entity: string; name: string; note?: string }[];
  timers?: string[];
  security?: {
    locks?: { entity: string; name: string }[];
    windows?: string[];
    doors?: string[];
    motion?: string[];
    smoke?: string[];
    leak?: string[];
    doorbell?: string;
    stove?: string;
  };
}

export const DEFAULT_CONFIG: PanelConfig = {
  plan: 'sensor.claude_home_varmeplan',
  usage: 'sensor.claude_home_forslag',
  journal: 'sensor.claude_home_dagbok',
  brief: 'sensor.claude_home_morgonbesked',
  heatMode: 'input_select.claude_home_varmelage',
  sceneSelect: 'input_select.claude_home_hemlage',
  language: 'sv',
};

export async function loadConfig(): Promise<PanelConfig> {
  try {
    const r = await fetch('./config.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    return { ...DEFAULT_CONFIG, ...((await r.json()) as PanelConfig) };
  } catch {
    return DEFAULT_CONFIG;
  }
}
