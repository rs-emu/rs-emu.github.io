// SPDX-License-Identifier: Apache-2.0
import {mount} from './app.js';
const theme = new URLSearchParams(location.search).get('theme');
if (['light','dark'].includes(theme)) document.documentElement.dataset.theme = theme;
mount(document.querySelector('[data-mount="playground"]'));
