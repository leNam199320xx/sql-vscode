import * as vscode from 'vscode';
import { clearAllPoolsAndCache } from './sqlService';
import { registerDbCommands } from './commands/dbCommands';
import { registerFileCommands } from './commands/fileCommands';

export function activate(context: vscode.ExtensionContext) {
    registerDbCommands(context);
    registerFileCommands(context);
}

export async function deactivate() {
    await clearAllPoolsAndCache();
}
