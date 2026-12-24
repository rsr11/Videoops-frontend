import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Session } from '../auth/session';
import { Icon } from '../icons';
import { CONTACT_EMAIL, FEEDBACK_BODY, FEEDBACK_QUESTIONS, gmail, mailto } from './site-info';

// Plans: what the free beta includes, what is planned after it, and how to give feedback.
// Keep the numbers the same as videoops.plans.* in the API's application.properties.
@Component({
  selector: 'vo-plans',
  imports: [RouterLink, Icon],
  templateUrl: './plans.html',
  styleUrls: ['./info-page.css', './plans.css'],
})
export class Plans {
  readonly session = inject(Session);
  readonly email = CONTACT_EMAIL;
  readonly questions = FEEDBACK_QUESTIONS;
  readonly gmail = gmail('Beta feedback', FEEDBACK_BODY);
  readonly mailto = mailto('Beta feedback', FEEDBACK_BODY);

  readonly free = [
    '5 conversions a day, 30 a month',
    'Vertical, square and landscape',
    'Several videos and formats at once',
    'Videos up to 2 minutes and 100 MB',
    'Videos kept for 7 days',
  ];
  readonly planned = [
    {
      name: 'Pro',
      text: 'For creators and online stores.',
      items: [
        'Everything in the free beta',
        '50 conversions a day, 300 a month',
        'Videos up to 5 minutes',
        'Videos kept for 30 days',
      ],
    },
    {
      name: 'Agency',
      text: 'For teams with many clients.',
      items: [
        'Everything in the free beta',
        '200 conversions a day, 1,500 a month',
        'Videos up to 10 minutes',
        'Videos kept for 90 days',
      ],
    },
  ];
}
