import type { ControlLightInput, HomeAssistantState, LightState } from './types.js';
import { HomeAssistantClient } from './ha-client.js';

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function getFriendlyName(state: HomeAssistantState): string {
  const name = state.attributes.friendly_name;
  return typeof name === 'string' ? name : state.entity_id;
}

function toLightState(state: HomeAssistantState): LightState {
  const attributes = state.attributes;
  return {
    entity_id: state.entity_id,
    friendly_name: getFriendlyName(state),
    state: state.state,
    area_id: typeof attributes.area_id === 'string' ? attributes.area_id : undefined,
    device_id: typeof attributes.device_id === 'string' ? attributes.device_id : undefined,
    brightness: typeof attributes.brightness === 'number' ? attributes.brightness : undefined,
    brightness_pct: typeof attributes.brightness_pct === 'number' ? attributes.brightness_pct : undefined,
    color_mode: typeof attributes.color_mode === 'string' ? attributes.color_mode : undefined,
    supported_color_modes: Array.isArray(attributes.supported_color_modes)
      ? attributes.supported_color_modes.filter((value): value is string => typeof value === 'string')
      : undefined,
    hs_color: Array.isArray(attributes.hs_color) && attributes.hs_color.length === 2
      ? [Number(attributes.hs_color[0]), Number(attributes.hs_color[1])]
      : undefined,
    rgb_color: Array.isArray(attributes.rgb_color) && attributes.rgb_color.length === 3
      ? [Number(attributes.rgb_color[0]), Number(attributes.rgb_color[1]), Number(attributes.rgb_color[2])]
      : undefined,
    color_temp_kelvin: typeof attributes.color_temp_kelvin === 'number' ? attributes.color_temp_kelvin : undefined,
    effect: typeof attributes.effect === 'string' ? attributes.effect : undefined,
    effect_list: Array.isArray(attributes.effect_list)
      ? attributes.effect_list.filter((value): value is string => typeof value === 'string')
      : undefined
  };
}

function buildAllowedMatchers(allowedLights: string[], allowedNames: string[]): { ids: Set<string>; names: Set<string> } {
  return {
    ids: new Set(allowedLights.map(normalizeText)),
    names: new Set(allowedNames.map(normalizeText))
  };
}

async function resolveAllowedStates(
  client: HomeAssistantClient,
  allowedLights: string[],
  allowedNames: string[]
): Promise<LightState[]> {
  const states = await client.getStates();
  const { ids, names } = buildAllowedMatchers(allowedLights, allowedNames);

  return states
    .filter((state) => state.entity_id.startsWith('light.'))
    .filter((state) => {
      if (ids.size === 0 && names.size === 0) {
        return true;
      }
      const entityId = normalizeText(state.entity_id);
      const friendlyName = normalizeText(getFriendlyName(state));
      return ids.has(entityId) || names.has(friendlyName);
    })
    .map(toLightState);
}

async function resolveAllowedEntityIdSet(
  client: HomeAssistantClient,
  allowedLights: string[],
  allowedNames: string[]
): Promise<Set<string>> {
  const allowedStates = await resolveAllowedStates(client, allowedLights, allowedNames);
  return new Set(allowedStates.map((state) => normalizeText(state.entity_id)));
}

function assertEntityAllowed(entityId: string, allowedEntityIds: Set<string>): void {
  if (allowedEntityIds.size === 0) {
    return;
  }

  if (!allowedEntityIds.has(normalizeText(entityId))) {
    throw new Error('当前仅允许控制白名单中的灯光实体。');
  }
}

export async function listLights(client: HomeAssistantClient, allowedLights: string[], allowedNames: string[]): Promise<LightState[]> {
  return resolveAllowedStates(client, allowedLights, allowedNames);
}

export async function getLightState(client: HomeAssistantClient, entityId: string, allowedLights: string[], allowedNames: string[]): Promise<LightState> {
  if (!entityId.startsWith('light.')) {
    throw new Error('entity_id must start with light.');
  }

  const allowedEntityIds = await resolveAllowedEntityIdSet(client, allowedLights, allowedNames);
  assertEntityAllowed(entityId, allowedEntityIds);

  const state = await client.getState(entityId);
  return toLightState(state);
}

export async function controlLight(
  client: HomeAssistantClient,
  input: ControlLightInput,
  allowedLights: string[],
  allowedNames: string[]
): Promise<{ success: boolean; entity_id: string; service: string; result: unknown }> {
  if (!input.entity_id.startsWith('light.')) {
    throw new Error('entity_id must start with light.');
  }

  const allowedEntityIds = await resolveAllowedEntityIdSet(client, allowedLights, allowedNames);
  assertEntityAllowed(input.entity_id, allowedEntityIds);

  let service = 'turn_on';
  const data: Record<string, unknown> = {
    entity_id: input.entity_id
  };

  if (input.action === 'off') {
    service = 'turn_off';
  } else if (input.action === 'toggle') {
    service = 'toggle';
  } else {
    if (typeof input.brightness_pct === 'number') {
      data.brightness_pct = input.brightness_pct;
    }
    if (input.rgb_color) {
      data.rgb_color = input.rgb_color;
    }
    if (input.hs_color) {
      data.hs_color = input.hs_color;
    }
    if (typeof input.color_temp_kelvin === 'number') {
      data.color_temp_kelvin = input.color_temp_kelvin;
    }
    if (input.effect) {
      data.effect = input.effect;
    }
    if (typeof input.transition === 'number') {
      data.transition = input.transition;
    }
    if (input.flash) {
      data.flash = input.flash;
    }
  }

  const result = await client.callService('light', service, data);
  return {
    success: true,
    entity_id: input.entity_id,
    service,
    result
  };
}
