import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CONTACT_EMAIL, LAST_UPDATED, OWNER, mailto } from './site-info';

@Component({
  selector: 'vo-terms',
  imports: [RouterLink],
  templateUrl: './terms.html',
  styleUrl: './info-page.css',
})
export class Terms {
  readonly owner = OWNER;
  readonly email = CONTACT_EMAIL;
  readonly updated = LAST_UPDATED;
  readonly question = mailto('Question about the terms');
  readonly sections = [
    { id: 'about', label: 'About these terms' },
    { id: 'account', label: 'Your account' },
    { id: 'videos', label: 'Your videos' },
    { id: 'use', label: 'Fair use and limits' },
    { id: 'service', label: 'The service' },
    { id: 'liability', label: 'Liability' },
    { id: 'ending', label: 'Ending your use' },
    { id: 'changes', label: 'Changes and law' },
  ];
}
