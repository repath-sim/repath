// The film is the app on a stage: the same fonts, the same stylesheet, the same page.
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '$web/app.css';
import './film.css';
import { mount } from 'svelte';
import Film from './Film.svelte';

mount(Film, { target: document.getElementById('film') });
