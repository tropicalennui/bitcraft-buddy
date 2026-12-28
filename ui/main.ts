import { mount } from 'svelte';
import './app.css';
import NoStorage from './NoStorage.svelte';

const target = document.getElementById('app')!;
// Loaded separately, because it needs the browser's storage as soon as it starts.
import('./App.svelte').then(({ default: App }) => mount(App, { target }), (e) => {
  console.error(e);
  mount(NoStorage, { target });
});
