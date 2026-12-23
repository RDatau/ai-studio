export interface ResolvedHFSpaceTarget {
  connectTarget: string;
  spaceHost: string;
  displayLabel: string;
}

export function resolveHFSpaceTargets(
  rawSpaceUrl: string | undefined,
  defaultSpaceUrl: string
): ResolvedHFSpaceTarget {
  let trimmed = (rawSpaceUrl || '').trim();
  if (!trimmed || /^https?:\/?\/?$/i.test(trimmed)) {
    trimmed = defaultSpaceUrl.trim();
  }

  // Strip trailing slashes
  trimmed = trimmed.replace(/\/+$/, '');

  // Case 1: Hugging Face Space page URL: https://huggingface.co/spaces/owner/repo
  const hfPageMatch = trimmed.match(/(?:https?:\/\/)?(?:www\.)?huggingface\.co\/spaces\/([^\/\s?#]+)\/([^\/\s?#]+)/i);
  if (hfPageMatch) {
    const owner = hfPageMatch[1];
    const repo = hfPageMatch[2];
    const connectTarget = `${owner}/${repo}`;
    const cleanOwner = owner.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const cleanRepo = repo.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    return {
      connectTarget,
      spaceHost: `https://${cleanOwner}-${cleanRepo}.hf.space`,
      displayLabel: connectTarget,
    };
  }

  // Case 2: Direct .hf.space URL (with or without protocol)
  if (trimmed.includes('.hf.space')) {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(withProto);
      return {
        connectTarget: parsed.origin,
        spaceHost: parsed.origin,
        displayLabel: parsed.host,
      };
    } catch {
      const cleanHost = withProto.replace(/\/+$/, '');
      return {
        connectTarget: cleanHost,
        spaceHost: cleanHost,
        displayLabel: cleanHost,
      };
    }
  }

  // Case 3: Plain owner/repo format (not a full URL)
  if (!/^https?:\/\//i.test(trimmed) && /^[^\/\s?#]+\/[^\/\s?#]+$/.test(trimmed)) {
    const [owner, repo] = trimmed.split('/');
    const cleanOwner = owner.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const cleanRepo = repo.toLowerCase().replace(/[^a-z0-9-]/g, '-');
    return {
      connectTarget: `${owner}/${repo}`,
      spaceHost: `https://${cleanOwner}-${cleanRepo}.hf.space`,
      displayLabel: `${owner}/${repo}`,
    };
  }

  // Case 4: Custom Gradio URL
  const fallbackUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(fallbackUrl);
    return {
      connectTarget: parsed.origin,
      spaceHost: parsed.origin,
      displayLabel: parsed.host,
    };
  } catch {
    if (defaultSpaceUrl !== rawSpaceUrl) {
      return resolveHFSpaceTargets(defaultSpaceUrl, defaultSpaceUrl);
    }
    return {
      connectTarget: trimmed,
      spaceHost: trimmed,
      displayLabel: trimmed,
    };
  }
}

export function resolveGradioFileUrl(
  fileUrl: string,
  client: any,
  fallbackHost: string
): string {
  const clientRoot = client?.config?.root;
  const spaceHost =
    typeof clientRoot === 'string' && /^https?:\/\//i.test(clientRoot)
      ? clientRoot.replace(/\/+$/, '')
      : fallbackHost.replace(/\/+$/, '');

  if (fileUrl.startsWith('/file=') || fileUrl.startsWith('/gradio_api/file=')) {
    return `${spaceHost}${fileUrl}`;
  }
  if (!fileUrl.startsWith('http://') && !fileUrl.startsWith('https://') && !fileUrl.startsWith('data:')) {
    return `${spaceHost}/gradio_api/file=${fileUrl}`;
  }
  return fileUrl;
}
