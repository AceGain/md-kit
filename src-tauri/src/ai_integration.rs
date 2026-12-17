use serde::Serialize;
use std::{
    env, fs, io,
    path::{Path, PathBuf},
};
use tauri::Manager;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Integration {
    executable: PathBuf,
    installed: bool,
    on_path: bool,
    skill_dir: PathBuf,
    skill_installed: bool,
    skill_conflict: bool,
}

fn skill_dir() -> Option<PathBuf> {
    let home = env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .or_else(|| env::home_dir().map(|home| home.join(".codex")))?;
    Some(home.join("skills/md-kit"))
}

fn status(cli: &Path, skill_dir: PathBuf, paths: impl Iterator<Item = PathBuf>) -> Integration {
    let executable = cli.join(format!("mdkit{}", env::consts::EXE_SUFFIX));
    let installed = executable.is_file()
        && cli
            .join(format!("mdkit-fs{}", env::consts::EXE_SUFFIX))
            .is_file();
    let on_path = installed
        && paths
            .filter(|dir| dir.is_absolute())
            .map(|dir| dir.join(executable.file_name().unwrap()))
            .find(|candidate| candidate.is_file())
            .is_some_and(|first| {
                first.canonicalize().is_ok_and(|path| {
                    executable
                        .canonicalize()
                        .is_ok_and(|expected| path == expected)
                })
            });
    let skill_installed = skill_dir.join("SKILL.md").is_file();
    Integration {
        executable,
        installed,
        on_path,
        skill_conflict: !skill_installed && skill_dir.symlink_metadata().is_ok(),
        skill_dir,
        skill_installed,
    }
}

#[tauri::command]
pub(super) async fn ai_integration(window: tauri::WebviewWindow) -> Result<Integration, ()> {
    if window.label() != "main" {
        return Err(());
    }
    let cli = window.path().resource_dir().map_err(|_| ())?.join("cli");
    let path = env::var_os("PATH").unwrap_or_default();
    let skill = skill_dir().ok_or(())?;
    tauri::async_runtime::spawn_blocking(move || status(&cli, skill, env::split_paths(&path)))
        .await
        .map_err(|_| ())
}

// Only ship these reviewed files. The webview cannot select a source or destination.
fn install_skill(target: &Path) -> io::Result<()> {
    let parent = target.parent().unwrap();
    fs::create_dir_all(parent)?;
    let staging = tempfile::tempdir_in(parent)?;
    for (name, content) in [
        (
            "SKILL.md",
            include_bytes!("../../skills/md-kit/SKILL.md").as_slice(),
        ),
        (
            "agents/openai.yaml",
            include_bytes!("../../skills/md-kit/agents/openai.yaml").as_slice(),
        ),
        (
            "scripts/Invoke-MdKit.ps1",
            include_bytes!("../../skills/md-kit/scripts/Invoke-MdKit.ps1").as_slice(),
        ),
    ] {
        let file = staging.path().join(name);
        fs::create_dir_all(file.parent().unwrap())?;
        fs::write(file, content)?;
    }
    if target.symlink_metadata().is_ok() {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    fs::rename(staging.path(), target)
}

#[tauri::command]
pub(super) fn install_mdkit_skill(window: tauri::WebviewWindow) -> Result<(), ()> {
    if window.label() != "main" {
        return Err(());
    }
    install_skill(&skill_dir().ok_or(())?).map_err(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skill_install_is_complete_and_never_replaces_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("skills/md-kit");
        install_skill(&target).unwrap();
        assert!(target.join("agents/openai.yaml").is_file());
        assert!(target.join("scripts/Invoke-MdKit.ps1").is_file());
        let skill = target.join("SKILL.md");
        fs::write(&skill, "custom").unwrap();
        assert!(install_skill(&target).is_err());
        assert_eq!(fs::read_to_string(skill).unwrap(), "custom");
    }

    #[test]
    fn status_requires_both_files_and_detects_a_shadowed_cli() {
        let dir = tempfile::tempdir().unwrap();
        let cli = dir.path().join("MD Kit/cli");
        let skill = dir.path().join("skills/md-kit");
        fs::create_dir_all(&cli).unwrap();
        let probe = |paths: Vec<PathBuf>| status(&cli, skill.clone(), paths.into_iter());
        let exe = probe(vec![]).executable;
        fs::write(&exe, "").unwrap();
        assert!(!probe(vec![cli.clone()]).installed);
        fs::write(cli.join(format!("mdkit-fs{}", env::consts::EXE_SUFFIX)), "").unwrap();
        assert!(probe(vec![cli.clone()]).on_path);
        fs::write(dir.path().join(exe.file_name().unwrap()), "").unwrap();
        assert!(!probe(vec![dir.path().into(), cli.clone()]).on_path);
        fs::create_dir_all(&skill).unwrap();
        assert!(probe(vec![]).skill_conflict);
        assert!(install_skill(&skill).is_err());
    }
}
