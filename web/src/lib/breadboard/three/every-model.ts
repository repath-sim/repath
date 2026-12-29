/** Imported by what needs every 3D model there is from the start, which is the tests: see `families.ts`. */

import { registerFamily } from './families';
import * as cases from './models/cases';
import * as modules from './models/modules';

registerFamily('cases', cases);
registerFamily('modules', modules);
