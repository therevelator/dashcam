import { registerRootComponent } from 'expo';
import { AppRegistry, Platform } from 'react-native';

// întâi jurnalul, ca să prindă și erorile de la încărcarea aplicației
import './src/lib/debugLogStart';
import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);

// Android: cât e „în curs” sarcina asta, ceasurile din JavaScript merg și cu aplicația în fundal.
// O pornește și o încheie KeepAliveService.kt, deci promisiunea nu se termină niciodată singură.
if (Platform.OS === 'android') AppRegistry.registerHeadlessTask('DashcamKeepAlive', () => () => new Promise<void>(() => {}));
