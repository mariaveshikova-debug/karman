"use client";

import { useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { PocketIcon } from "@/components/pocket-icon";
import { Button } from "@/components/ui/button";

export function ConfirmDeletion({
  label, title, name, description, confirm, action, triggerText, confirmClassName = "pocket-delete-confirm",
}: {
  label: string;
  title: string;
  name: string;
  description: string;
  confirm: string;
  action: () => Promise<void | string>;
  triggerText?: string;
  confirmClassName?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [error, setError] = useState<string>();

  function open() {
    setError(undefined);
    dialog.current?.showModal();
    cancel.current?.focus();
  }

  return (
    <>
      {triggerText ? (
        <Button ref={trigger} type="button" variant="secondary" className="pocket-delete-trigger"
          aria-label={label} onClick={open}>{triggerText}</Button>
      ) : (
        <button ref={trigger} type="button" className="pocket-icon-action pocket-icon-action--danger"
          aria-label={label} onClick={open}><PocketIcon name="trash" /></button>
      )}
      <dialog ref={dialog} className="pocket-delete-dialog" aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`} onClose={() => trigger.current?.focus()}
        onCancel={(event) => {
          if (event.currentTarget.querySelector('button[type="submit"]:disabled')) event.preventDefault();
        }}>
        <div className="pocket-delete-panel">
          <span className="pocket-icon-tile"><PocketIcon name="trash" /></span>
          <h2 id={`${id}-title`}>{title}</h2>
          <p>{name}</p>
          <p id={`${id}-description`}>{description}</p>
          <form action={async () => {
            setError(undefined);
            const message = await action();
            if (message) setError(message);
            else dialog.current?.close();
          }} className="pocket-delete-actions">
            {error && <p role="alert" className="text-danger">{error}</p>}
            <DialogActions label={confirm} confirmClassName={confirmClassName} cancel={cancel} onCancel={() => dialog.current?.close()} />
          </form>
        </div>
      </dialog>
    </>
  );
}

function DialogActions({ label, confirmClassName, cancel, onCancel }: {
  label: string;
  confirmClassName?: string;
  cancel: React.Ref<HTMLButtonElement>;
  onCancel: () => void;
}) {
  const { pending } = useFormStatus();
  return <>
    <Button type="submit" size="lg" variant="destructive" className={confirmClassName} disabled={pending}>{label}</Button>
    <Button ref={cancel} type="button" size="lg" variant="secondary" disabled={pending} onClick={onCancel}>Отмена</Button>
  </>;
}
