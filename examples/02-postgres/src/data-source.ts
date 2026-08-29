import { DataSource } from 'typeorm';
import { databaseUrl } from './database-url.js';

export function createDataSource(environment: NodeJS.ProcessEnv = process.env): DataSource {
  return new DataSource({
    type: 'postgres',
    url: databaseUrl(environment),
    synchronize: false,
    migrationsRun: false,
    logging: environment.NODE_ENV === 'development' ? ['error'] : false,
  });
}
