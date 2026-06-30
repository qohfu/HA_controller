export type LightControlAction = 'on' | 'off' | 'toggle' | 'set';

export type LightState = {
  entity_id: string;
  friendly_name: string;
  state: string;
  area_id?: string;
  device_id?: string;
  brightness?: number;
  brightness_pct?: number;
  color_mode?: string;
  supported_color_modes?: string[];
  hs_color?: [number, number];
  rgb_color?: [number, number, number];
  color_temp_kelvin?: number;
  effect?: string;
  effect_list?: string[];
};

export type HomeAssistantState = {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
};

export type AllowedLightConfig = {
  entity_id: string;
  display_name?: string;
};

export type ControlLightInput = {
  entity_id: string;
  action: LightControlAction;
  brightness_pct?: number;
  rgb_color?: [number, number, number];
  hs_color?: [number, number];
  color_temp_kelvin?: number;
  effect?: string;
  transition?: number;
  flash?: 'short' | 'long';
};
