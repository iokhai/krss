import type { Locale } from './config';

export type PluginScope = 'system' | 'user';

export type LocalizedText = Record<Locale, string>;

export type PluginConfigFieldType =
	| 'text'
	| 'secret'
	| 'number'
	| 'boolean'
	| 'select'
	| 'textarea';

export interface PluginConfigField {
	key: string;
	type: PluginConfigFieldType;
	label: LocalizedText;
	placeholder?: string;
	default?: string | number | boolean;
	required?: boolean;
	min?: number;
	max?: number;
	options?: Array<{ value: string; label: LocalizedText }>;
}

export type PluginActionIcon = 'file-text' | 'send' | 'sparkles' | 'globe' | 'zap';

export interface PluginEntryActionDescriptor {
	id: string;
	label: LocalizedText;
	icon?: PluginActionIcon;
}

export interface PluginEntryActionResult {
	toast?: string;
	replaceContentHtml?: string;
	card?: {
		title: string;
		body: string;
		link?: string;
	};
	openUrl?: string;
}

export interface PluginManifest {
	id: string;
	name: string;
	version: string;
	description?: string;
	author?: string;
	scope: PluginScope;
	entry: string;
}

export interface PluginSummary {
	id: string;
	name: string;
	version: string;
	description: string;
	author: string;
	scope: PluginScope;
	enabled: boolean;
	configFields: PluginConfigField[];
	/** Public config values; `secret` fields are omitted and tracked in `configuredSecrets` */
	config: Record<string, string | number | boolean>;
	configuredSecrets: string[];
	entryActions: PluginEntryActionDescriptor[];
}

export interface ActiveEntryAction {
	pluginId: string;
	pluginName: string;
	actionId: string;
	label: LocalizedText;
	icon: PluginActionIcon;
}

export function pickLocalized(text: LocalizedText, locale: Locale): string {
	return text[locale] ?? text.en;
}
