import { attachErrorHandler, createApiApp } from '../server/app';

const app = createApiApp();
attachErrorHandler(app);

export default app;
