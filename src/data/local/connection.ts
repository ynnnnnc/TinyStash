import * as SQLite from "expo-sqlite";
import { Platform } from "react-native";

const DB_NAME = "tingstash.db";
let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (Platform.OS !== "web") return SQLite.openDatabaseAsync(DB_NAME);

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await SQLite.openDatabaseAsync(DB_NAME);
    } catch (error: unknown) {
      lastError = error;
      if (attempt < 3) {
        await new Promise<void>((resolve) => setTimeout(resolve, 500));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("数据库连续三次打开失败");
}

export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = openDatabase().catch((error) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

export async function withExclusiveTransaction<T>(
  task: (transaction: SQLite.SQLiteDatabase) => Promise<T>
): Promise<T> {
  const database = await getDatabase();
  let result!: T;
  await database.withExclusiveTransactionAsync(async (transaction) => {
    result = await task(transaction);
  });
  return result;
}
