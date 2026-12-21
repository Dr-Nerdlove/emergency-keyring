// Central configuration. Everything that differs between deployments lives here.

/** Working title of the product. This is the only place where the name is written. */
export const APP_NAME = 'Notfall-Anhänger';

/** Test version: shows a warning banner on every page. */
export const TEST_MODE = true;

/**
 * Base address that generated links point to. It is written onto every NFC chip and QR code and can
 * never be changed for tags already made. The project stays on this GitHub address (no own domain): never
 * rename the account or the repository and never change this value, or printed tags stop working.
 * Must start with https:// and end with a slash.
 */
export const LINK_BASE_URL = 'https://dr-nerdlove.github.io/emergency-keyring/';

/** Text of the test banner. */
export const TEST_BANNER_TEXT = 'Testversion – nur erfundene Daten eingeben';
