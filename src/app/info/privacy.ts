import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CONTACT_EMAIL, LAST_UPDATED, OWNER, mailto } from './site-info';

@Component({
  selector: 'vo-privacy',
  imports: [RouterLink],
  templateUrl: './privacy.html',
  styleUrl: './info-page.css',
})
export class Privacy {
  readonly owner = OWNER;
  readonly email = CONTACT_EMAIL;
  readonly updated = LAST_UPDATED;
  readonly request = mailto('Privacy request');
  readonly sections = [
    { id: 'who', label: 'Who runs VideoOps' },
    { id: 'collect', label: 'What we collect' },
    { id: 'use', label: 'How we use it' },
    { id: 'cookies', label: 'Cookies and storage' },
    { id: 'providers', label: 'Services we use' },
    { id: 'keep', label: 'How long we keep it' },
    { id: 'rights', label: 'Your choices' },
    { id: 'security', label: 'Security' },
    { id: 'children', label: 'Age' },
    { id: 'changes', label: 'Changes' },
  ];
}
