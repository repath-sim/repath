// The stage: the ground of the app's canvas, the app in windows on it, and the words.
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '$lib/../app.css';
import './stage.css';
import { mount } from 'svelte';
import Stage from './Stage.svelte';

mount(Stage, { target: document.getElementById('stage') });
