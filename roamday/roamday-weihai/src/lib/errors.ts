export class AppError extends Error {
	readonly status: number;
	readonly code: string;
	readonly field?: string;
	readonly affectedCount?: number;

	constructor(status: number, code: string, message: string, field?: string, affectedCount?: number) {
		super(message);
		this.name = 'AppError';
		this.status = status;
		this.code = code;
		this.field = field;
		this.affectedCount = affectedCount;
	}

	static badRequest(message: string, field?: string, code = 'VALIDATION_ERROR'): AppError {
		return new AppError(400, code, message, field);
	}

	static conflict(message: string, code: string, affectedCount: number, field?: string): AppError {
		return new AppError(409, code, message, field, affectedCount);
	}

	static notFound(code: string, message: string): AppError {
		return new AppError(404, code, message);
	}
}
