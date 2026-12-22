import type { NextFunction, Request, Response } from "express";
import config from "./config-loader";

export function logErrors(
	err: Error,
	_req: Request,
	_res: Response,
	next: NextFunction,
): void {
	console.error(err.stack);
	next(err);
}

export function clientErrorHandler(
	err: Error,
	req: Request,
	res: Response,
	next: NextFunction,
): void {
	if (req.xhr) {
		res.status(500).send({ error: "Something failed!" });
		return;
	}
	next(err);
}

export function errorHandler(
	err: Error,
	_req: Request,
	res: Response,
	_next: NextFunction,
): void {
	res.status(500);
	res.render("error", { error: err });
}

export function checkAuth(
	req: Request,
	res: Response,
	next: NextFunction,
): void {
	if (config.token) {
		console.log(`checkAuth ${req.url}`);
		if (config.token !== req.get("api-token")) {
			res.status(400).send("Bad Request");
			return;
		}
	}

	next();
}
