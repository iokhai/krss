import pino from 'pino';

export const logger = pino({
	level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
	redact: {
		paths: [
			'password',
			'apiPassword',
			'passwordHash',
			'apiPasswordHash',
			'feverKey',
			'token',
			'tokenHash',
			'req.headers.authorization',
			'req.headers.cookie'
		],
		censor: '[REDACTED]'
	}
});
