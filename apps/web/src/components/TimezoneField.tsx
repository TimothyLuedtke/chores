import { useMemo } from 'react';
import { SelectField } from './Field';

/** The time zone this device is set to. */
export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function allTimezones(): string[] {
  const supported = (Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] })
    .supportedValuesOf;
  try {
    return supported ? supported('timeZone') : [];
  } catch {
    return [];
  }
}

export function TimezoneField({
  value,
  onChange,
  error,
  disabled,
}: {
  value: string;
  onChange: (timezone: string) => void;
  error?: string;
  disabled?: boolean;
}) {
  const zones = useMemo(() => {
    const list = new Set(allTimezones());
    list.add('UTC');
    list.add(value);
    return [...list].sort();
  }, [value]);

  return (
    <SelectField
      label="Time zone"
      hint="Decides when a day starts and ends for everyone in the household."
      value={value}
      onChange={(event) => onChange(event.target.value)}
      error={error}
      disabled={disabled}
    >
      {zones.map((zone) => (
        <option key={zone} value={zone}>
          {zone.replaceAll('_', ' ')}
        </option>
      ))}
    </SelectField>
  );
}
