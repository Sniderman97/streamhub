import { useEffect, useRef, type ReactNode } from 'react';
import { cx } from '../hub';
import { Icon } from './Icon';

/** A modal built on the native <dialog>: focus trapping and Esc-to-close come for free. */
export function Modal({
  label,
  className,
  onClose,
  children,
}: {
  label: string;
  className?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className={cx('modal', className)}
      aria-label={label}
      onClose={onClose}
      onClick={(e) => {
        // A click on the dialog element itself (not its contents) is a click on the backdrop.
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="modal-panel">
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        {children}
      </div>
    </dialog>
  );
}
