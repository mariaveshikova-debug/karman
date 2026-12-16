"use client";

export function ScheduleSwitch({ name, label, checked, onChange }: {
  name: string; label: string; checked: boolean; onChange: (enabled: boolean) => void;
}) {
  return (
    <label className="pocket-checkbox-label cursor-pointer">
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" role="switch" className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0" name={name} checked={checked}
          onChange={(event) => onChange(event.target.checked)} />
        <span aria-hidden="true" className="flex h-ui-20 w-ui-32 items-center rounded-round bg-ui-secondary p-ui-2
          ring-1 ring-line peer-checked:bg-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2
          peer-focus-visible:outline-primary after:size-ui-16 after:rounded-round after:bg-surface
          peer-checked:after:translate-x-ui-12" />
      </span>
      {label}
    </label>
  );
}
