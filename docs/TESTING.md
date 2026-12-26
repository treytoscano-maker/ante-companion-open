# Testing

You need Node 24, Python 3 and the Chromium build that Playwright installs.

```bash
npm ci
npx playwright install chromium
npm test
```

The browser tests run offline and make no paid calls. The script stops at the first failure.

## Fonts on Linux

`tests/layerstyle.cjs` compares font matches and needs Georgia, which comes with macOS. Without Georgia that check fails and `npm test` stops there. You can still run the later scripts one at a time from the list in `work/test.sh`.

## Mac app

After `bash work/build.sh`, run `bash work/native.sh`. This needs a Mac with a desktop session.

## Sample image

`app/assets/sample.png` and `native/test-card.png` are the same made-up screen, drawn from `tests/fixtures/sample.html` at 1182 × 724. Several tests click fixed points in it, so keep the layout if you replace it.
