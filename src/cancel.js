import { Router } from 'express';
import { manageSections } from './events.js';

export const cancelRouter = Router();

manageSections.push(async () => '');
