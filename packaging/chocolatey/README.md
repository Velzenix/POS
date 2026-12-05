# Chocolatey package

This directory contains the source for Velzenix's Chocolatey Community Repository
package. It installs the official versioned Windows x64 release artifact rather
than embedding the application binary in the package.

Before publishing a release:

1. Update the version and release URLs in `velzenix.nuspec` and
   `tools/chocolateyinstall.ps1`.
2. Replace `checksum64` with the SHA-256 published for the matching official
   installer.
3. Run `choco pack packaging/chocolatey/velzenix.nuspec`.
4. Test install, first launch, upgrade, uninstall, and reinstall in a disposable
   Windows virtual machine. Confirm uninstall preserves shop data.
5. Submit the resulting package only from the Velzenix-maintained Chocolatey
   account and retain access to moderation notices.

The package page must use `https://www.velzenix.com/` as the project website and
`https://github.com/Velzenix/POS` as the source repository.
