import {requireOptionalNativeModule} from 'expo';
import {createNativeBoundaryProbe, type NativeBoundaryModule} from './nativeBoundaryProbe';

// Development-only entry point. The application does not import this probe.
export function loadNativeBoundaryProbe() {
  return createNativeBoundaryProbe(requireOptionalNativeModule<NativeBoundaryModule>('NaikanBoundaryProbe'));
}
