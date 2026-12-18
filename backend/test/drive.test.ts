import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveFolderId } from '../src/integrations/google-drive';
import { guessBidTitle } from '../src/documents/bid-titles';

test('Drive folder links give the folder id', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
  assert.equal(driveFolderId(`https://drive.google.com/drive/folders/${id}`), id);
  assert.equal(driveFolderId(`https://drive.google.com/drive/folders/${id}?usp=sharing`), id);
  assert.equal(driveFolderId(`https://drive.google.com/drive/u/1/folders/${id}`), id);
  assert.equal(driveFolderId(`https://drive.google.com/open?id=${id}`), id);
  assert.equal(driveFolderId(id), id);
  assert.equal(driveFolderId('not a link'), null);
});

test('application document type is guessed from the file name', () => {
  assert.equal(guessBidTitle('Technical_compliance.pdf'), 'Technical Bid (BoQ Compliance, Datasheet)');
  assert.equal(guessBidTitle('DPIIT certificate.pdf'), 'DPIIT Startup Recognition');
  assert.equal(guessBidTitle('random scan.pdf'), 'random scan');
});
