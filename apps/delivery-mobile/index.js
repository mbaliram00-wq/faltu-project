import { registerRootComponent } from 'expo';
import App from './App';
import { registerBackgroundLocationTask } from './src/backgroundLocation';

// Must run before the app registers: the headless location service loads
// this bundle and looks the task up while it evaluates.
registerBackgroundLocationTask();

registerRootComponent(App);
