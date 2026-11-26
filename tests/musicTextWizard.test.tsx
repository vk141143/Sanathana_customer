import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MusicTextWizard } from '../src/components/audio/musicUi';

test('MusicTextWizard renders empty content when backend text is null or missing', () => {
  assert.equal(renderToStaticMarkup(<MusicTextWizard text={null} />), '<span aria-label=""></span>');
  assert.equal(renderToStaticMarkup(<MusicTextWizard text={undefined} />), '<span aria-label=""></span>');
});
