import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withHashLocation } from '@angular/router';
import { Shell } from './app/shell';
import { routes } from './app/app.routes';

// The file:// preview (npm run preview) has no <base href> and cannot rewrite its
// path, so it keeps routes in the URL hash. Served builds use normal paths.
const offline = location.protocol === 'file:';

bootstrapApplication(Shell, {
  providers: [provideRouter(routes, ...(offline ? [withHashLocation()] : []))],
}).catch((error) => console.error(error));
