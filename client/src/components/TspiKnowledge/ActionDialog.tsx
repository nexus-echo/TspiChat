import { useId, useState } from 'react';
import { Label, Button, Spinner, OGDialog, Textarea, OGDialogTemplate } from '@librechat/client';

/** Confirms one action, with a text the server needs when `inputLabel` is given. */
export default function ActionDialog({
  title,
  description,
  inputLabel,
  actionLabel,
  destructive = false,
  isLoading,
  onClose,
  onSubmit,
}: {
  title: string;
  description: string;
  inputLabel?: string;
  actionLabel: string;
  destructive?: boolean;
  isLoading: boolean;
  onClose: () => void;
  onSubmit: (text: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const blocked = isLoading || (inputLabel != null && !text.trim());
  return (
    <OGDialog open onOpenChange={(open) => !open && onClose()}>
      <OGDialogTemplate
        title={title}
        description={description}
        className="max-w-lg"
        main={
          inputLabel != null && (
            <div className="flex flex-col gap-1">
              <Label htmlFor={id}>{inputLabel}</Label>
              <Textarea
                id={id}
                value={text}
                maxLength={2000}
                onChange={(event) => setText(event.target.value)}
              />
            </div>
          )
        }
        buttons={
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'submit'}
            disabled={blocked}
            onClick={() => onSubmit(text.trim())}
          >
            {isLoading && <Spinner className="size-4" />}
            {actionLabel}
          </Button>
        }
      />
    </OGDialog>
  );
}
