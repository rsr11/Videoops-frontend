import { Component, input } from '@angular/core';

const paths = {
  layers: 'M2 7 12 2 22 7 12 12ZM2 12 12 17 22 12M2 17 12 22 22 17',
  arrow: 'M5 19 19 5M6 5h13v13',
  menu: 'M3 8H21M3 16H21',
  close: 'M5 5 19 19M5 19 19 5',
  play: 'M8 5 19 12 8 19Z',
  pause: 'M8 6V18 M16 6V18',
  muted: 'M11 4 5 9H2V15H5L11 20ZM16 10 21 15M21 10 16 15',
  sound: 'M11 4 5 9H2V15H5L11 20ZM15 8Q19 12 15 16M18 5Q25 12 18 19',
  check: 'M4 12 10 18 20 6',
  crop: 'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15',
  upload: 'M12 16V2 M5 9 12 2 19 9M3 15V21H21V15',
  sun: 'M12 8A4 4 0 1 0 12 16A4 4 0 1 0 12 8M12 2V4M12 20V22M2 12H4M20 12H22M5 5 6.4 6.4M17.6 17.6 19 19M5 19 6.4 17.6M17.6 6.4 19 5',
  moon: 'M20 14.5A8.5 8.5 0 1 1 9.5 4A7 7 0 0 0 20 14.5Z',
  download: 'M12 2V16 M5 9 12 16 19 9M3 16V21H21V16',
};

@Component({
  selector: 'vo-icon',
  host: { 'aria-hidden': 'true' },
  styles: ':host{display:inline-flex;flex:none}svg{width:1em;height:1em}',
  template: `<svg
    viewBox="0 0 24 24"
    [attr.fill]="name() === 'play' ? 'currentColor' : 'none'"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linejoin="round"
    stroke-linecap="round"
  >
    <path [attr.d]="paths[name()]" />
  </svg>`,
})
export class Icon {
  readonly name = input.required<keyof typeof paths>();
  readonly paths = paths;
}
