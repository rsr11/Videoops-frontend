import { Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CONTACT_EMAIL, mailto } from './site-info';

@Component({
  selector: 'vo-contact',
  imports: [RouterLink],
  templateUrl: './contact.html',
  styleUrls: ['./info-page.css', './contact.css'],
})
export class Contact {
  readonly email = CONTACT_EMAIL;
  readonly general = mailto('Hello');
  readonly copied = signal(false);
  readonly topics = [
    {
      title: 'Help with a video',
      text: 'An upload, conversion or download isn’t working. Include the file name and roughly when it happened.',
      subject: 'Help with a video',
    },
    {
      title: 'Privacy and your data',
      text: 'See, correct or delete your data, or delete your account. Write from the email you sign in with.',
      subject: 'Privacy request',
    },
    {
      title: 'Feedback',
      text: 'Ideas, a missing format, or something that felt confusing. All of it helps.',
      subject: 'Feedback',
    },
  ].map((topic) => ({ ...topic, href: mailto(topic.subject) }));

  async copy() {
    try {
      await navigator.clipboard.writeText(this.email);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2500);
    } catch {
      /* Clipboard blocked: the address is still shown on the page. */
    }
  }
}
