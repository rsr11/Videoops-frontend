import { Component, ElementRef, input, viewChild } from '@angular/core';
import { Icon } from '../icons';

let next = 0;

// Themed "Are you sure?" dialog for permanent actions. Uses the landing page's global
// dialog styles. ask() opens it and resolves true only when the user confirms.
@Component({
  selector: 'vo-confirm',
  imports: [Icon],
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.css',
})
export class ConfirmDialog {
  readonly heading = input.required<string>();
  readonly message = input.required<string>();
  readonly confirmLabel = input.required<string>();
  readonly id = 'confirm-' + ++next;

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private answer?: (confirmed: boolean) => void;

  ask(): Promise<boolean> {
    const dialog = this.dialog().nativeElement;
    this.answer?.(false);
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise((resolve) => (this.answer = resolve));
  }

  // Runs for every way the dialog closes: buttons, Escape key.
  closed() {
    this.answer?.(this.dialog().nativeElement.returnValue === 'confirm');
    this.answer = undefined;
  }
}
