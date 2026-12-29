import type { ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

/** Slides in from the right, and fills the screen on phones. Styles: styles/portal-page.css. */
export function Drawer({ onClose, kind, title, text, footer, children }: {
  onClose: () => void;
  kind: string;
  title: string;
  text: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="pp-drawer-shade" />
        <Dialog.Content className="pp-drawer">
          <div className="pp-drawer-head">
            <div>
              <p className="pp-drawer-kind">{kind}</p>
              <Dialog.Title className="pp-drawer-title">{title}</Dialog.Title>
              <Dialog.Description className="pp-drawer-text">{text}</Dialog.Description>
            </div>
            <Dialog.Close className="pp-btn is-icon" aria-label="Close"><X aria-hidden /></Dialog.Close>
          </div>
          <div className="pp-drawer-body">{children}</div>
          {footer ? <div className="pp-drawer-foot">{footer}</div> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
