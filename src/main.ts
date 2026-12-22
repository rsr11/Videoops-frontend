import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withHashLocation, withInMemoryScrolling } from '@angular/router';
import { Shell } from './app/shell';
import { routes } from './app/app.routes';

// The file:// preview (npm run preview) has no <base href> and cannot rewrite its
// path, so it keeps routes in the URL hash. Served builds use normal paths.
const offline = location.protocol === 'file:';

bootstrapApplication(Shell, {
  providers: [
    provideRouter(
      routes,
      // New pages open at the top (Back restores the old position); #links scroll to their section.
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' }),
      ...(offline ? [withHashLocation()] : []),
    ),
  ],
}).catch((error) => console.error(error));
