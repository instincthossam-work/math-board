# Nerdamer browser bundle

Unmodified full browser distribution from [Nerdamer](https://github.com/jiggzson/nerdamer), npm package **nerdamer@2.1.0** (Apache-2.0), published as `dist/bundle.js`. Package integrity verified against npm's published SHA-512:
`kZWgNYLxxf++5MrMLtnC41O1XCNlZpEMCBBYDmv0zjaAu/xQXSggB+EUGZfqnVSdGBwVli0pS4Or0ltpJbEw+Q==`.

The bundle includes decimal.js v10.6.0 (MIT); its complete license is retained alongside Nerdamer's license and bundled notice. The bundle is loaded only as a local Web Worker, with a bounded math-only adapter. No proprietary calculator code, image, ROM, firmware, branding or network service is included.

To reproduce: `npm pack nerdamer@2.1.0 --ignore-scripts` and extract `package/dist/bundle.js`, `package/dist/bundle.js.LICENSE.txt`, and `package/LICENSE.md`. The decimal.js license is in `decimal.js@10.6.0` (`package/LICENCE.md`).
