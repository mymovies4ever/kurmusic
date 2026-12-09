import { Platform } from 'react-native';
import { requireNativeModule } from 'expo';

const ApkInstaller = Platform.OS === 'web' ? null : requireNativeModule('ApkInstaller');

export async function installApk(fileUriString: string): Promise<boolean> {
	if (!ApkInstaller) return false;
	return await ApkInstaller.installApk(fileUriString);
}

export async function canInstallApk(): Promise<boolean> {
	if (!ApkInstaller) return false;
	return await ApkInstaller.canInstallApk();
}

export async function openUnknownAppSourcesSettings(): Promise<boolean> {
	if (!ApkInstaller) return false;
	return await ApkInstaller.openUnknownAppSourcesSettings();
}
