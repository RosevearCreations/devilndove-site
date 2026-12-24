import { captureRuntimeIncident } from "./_lib/adminAudit.js";

async function captureRuntimeIncidentSafely(env, request, incident) {
  try {
    await captureRuntimeIncident(env, request, incident);
  } catch {
    // Audit storage failure must not prevent the public catalogue fallback.
    console.warn("public_catalog_incident_capture_failed");
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=120",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
}

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeResults(result) {
  return Array.isArray(result?.results) ? result.results : [];
}

function slugify(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function repairProtocol(value) {
  const raw = normalizeText(value);
  if (!raw) return "";
  if (/^https?:\/\/.+/i.test(raw)) return raw;
  if (/^https?:\/[^/].+/i.test(raw)) {
    return raw.replace(/^https?:\//i, (match) =>
      match.toLowerCase().startsWith("https") ? "https://" : "http://"
    );
  }
  return raw;
}

function normalizeAbsoluteAssetUrl(value, assetOrigin, assetPrefix = "Itemsforsale") {
  const repaired = repairProtocol(value);
  if (!/^https?:\/\//i.test(repaired)) return repaired;

  try {
    const parsed = new URL(repaired);
    const origin = new URL(assetOrigin);

    if (parsed.origin !== origin.origin) {
      return repaired;
    }

    const parts = parsed.pathname.split("/").filter(Boolean);
    if (!parts.length) return repaired;

    if (parts[0].toLowerCase() === "itemsforsale") {
      parts[0] = assetPrefix;
      parsed.pathname = `/${parts.map(encodeURIComponent).join("/")}`;
      return parsed.toString();
    }

    return repaired;
  } catch {
    return repaired;
  }
}

function normalizeAssetKey(value, assetPrefix = "Itemsforsale") {
  const raw = repairProtocol(value).replace(/^\/+/, "");
  if (!raw) return "";

  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }

  const parts = raw.split("/").filter(Boolean);
  if (!parts.length) return "";

  if (parts.length === 1) {
    return `${assetPrefix}/${parts[0]}`;
  }

  if (parts[0].toLowerCase() === "itemsforsale") {
    parts[0] = assetPrefix;
  }

  return parts.join("/");
}

function buildAssetUrl(value, assetOrigin, assetPrefix = "Itemsforsale") {
  const raw = normalizeText(value);
  if (!raw) return "";

  const repaired = repairProtocol(raw);

  if (/^https?:\/\//i.test(repaired)) {
    return normalizeAbsoluteAssetUrl(repaired, assetOrigin, assetPrefix);
  }

  if (repaired.startsWith("/")) {
    return repaired;
  }

  const key = normalizeAssetKey(repaired, assetPrefix);
  if (!key) return "";

  if (/^https?:\/\//i.test(key) || key.startsWith("/")) {
    return normalizeAbsoluteAssetUrl(key, assetOrigin, assetPrefix);
  }

  const encoded = key
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");

  return `${assetOrigin.replace(/\/$/, "")}/${encoded}`;
}

function normalizeCreationItem(source, row = null, options = {}) {
  const assetOrigin = options.asset_origin || "https://assets.devilndove.com";
  const assetPrefix = options.asset_prefix || "Itemsforsale";

  const sourceImageFile = normalizeText(source.image_file);
  const sourceR2Key = normalizeAssetKey(source.r2_object_key || source.image_key || "", assetPrefix);
  const sourceImageValue =
    normalizeText(source.image_url) ||
    normalizeText(source.image) ||
    normalizeText(source.src);

  const rowImageValue = normalizeText(row?.image_url || "");
  const finalImageFile =
    sourceImageFile ||
    (sourceR2Key && !/^https?:\/\//i.test(sourceR2Key) ? sourceR2Key.split("/").pop() : "");

  const finalR2Key =
    (!/^https?:\/\//i.test(sourceR2Key) ? sourceR2Key : "") ||
    normalizeAssetKey(sourceImageFile, assetPrefix) ||
    normalizeAssetKey(rowImageValue, assetPrefix);

  const finalImageUrl =
    buildAssetUrl(rowImageValue, assetOrigin, assetPrefix) ||
    buildAssetUrl(sourceImageValue, assetOrigin, assetPrefix) ||
    buildAssetUrl(finalR2Key, assetOrigin, assetPrefix);

  const title = row?.name || source.title || source.name || "Creation";

  return {
    ...source,
    catalog_item_id: row?.catalog_item_id ? Number(row.catalog_item_id) : null,
    source_key: row?.source_key || source.source_key || source.id || '',
    id: source.id || row?.source_key || row?.catalog_item_id || slugify(title),
    name: row?.name || source.name || source.title || "Creation",
    title,
    slug: row?.slug || source.slug || slugify(title),
    section: row?.category || source.section || "Featured creation",
    category: row?.category || source.category || source.section || "Featured creation",
    type: row?.subcategory || row?.item_type || source.type || source.subcategory || "",
    subcategory: row?.subcategory || source.subcategory || row?.item_type || source.type || "",
    image: finalImageUrl,
    image_url: finalImageUrl,
    image_file: finalImageFile,
    r2_object_key: finalR2Key,
    description: row?.short_description || source.description || "",
    caption: row?.notes || source.caption || source.description || source.alt || "",
    notes: row?.notes || source.notes || "",
    material: source.material || source.materials || "",
    materials: Array.isArray(source.materials)
      ? source.materials
      : normalizeText(source.material)
        ? [normalizeText(source.material)]
        : [],
    tags: Array.isArray(source.tags) ? source.tags : [],
    updated_at: row?.updated_at || null,
    source: row ? "catalog_items" : "json",
  };
}


function listifyFacet(value) {
  if (Array.isArray(value)) return value.map(normalizeText).filter(Boolean);
  const text = normalizeText(value);
  return text ? text.split(/[|,;]/).map(normalizeText).filter(Boolean) : [];
}
function itemMaterials(item) { return [...listifyFacet(item.materials), ...listifyFacet(item.material), ...listifyFacet(item.medium)]; }
function itemProcesses(item) { return [...listifyFacet(item.processes), ...listifyFacet(item.process), ...listifyFacet(item.technique), ...listifyFacet(item.making_process)]; }
function itemLocalities(item) {
  const values = [...listifyFacet(item.locality), ...listifyFacet(item.location), ...listifyFacet(item.local_area), ...listifyFacet(item.provenance_location), ...listifyFacet(item.pickup_area)];
  if (normalizeText(`${item.description || ''} ${item.notes || ''}`).toLowerCase().includes('southern ontario')) values.push('Southern Ontario');
  return values.filter(Boolean);
}
function facetCounts(items, getter) {
  return Object.entries(items.reduce((acc, item) => { for (const key of getter(item)) acc[key] = (acc[key] || 0) + 1; return acc; }, {})).map(([label, count]) => ({ label, count })).sort((a, b) => a.label.localeCompare(b.label));
}

async function loadJsonFallback(request, assetOrigin, assetPrefix) {
  try {
    const response = await fetch(
      new URL("/data/itemsforsale/itemsforsale_items_master.json", request.url).toString(),
      { cf: { cacheTtl: 0, cacheEverything: false } }
    );

    if (!response.ok) {
      return { items: [], error: `Fallback responded ${response.status}.` };
    }

    const data = await response.json().catch(() => null);
    const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];

    return {
      items: items.map((item, index) =>
        normalizeCreationItem(
          {
            ...item,
            id:
              item.id ||
              item.slug ||
              `${slugify(item.name || item.title || "creation")}-${index + 1}`,
            name: item.name || item.title || `Creation ${index + 1}`,
            title: item.title || item.name || `Creation ${index + 1}`,
            slug: item.slug || slugify(item.name || item.title || `creation-${index + 1}`),
          },
          null,
          { asset_origin: assetOrigin, asset_prefix: assetPrefix }
        )
      ),
      error: "",
    };
  } catch (error) {
    return { items: [], error: error?.message || "Fallback load failed." };
  }
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.DB || env.DD_DB;
  const url = new URL(request.url);
  const query = normalizeText(url.searchParams.get("q")).toLowerCase();
  const requestedSurface = normalizeText(url.searchParams.get("surface")).toLowerCase();
  const surface = ["gallery","creations"].includes(requestedSurface) ? requestedSurface : "creations";
  const like = `%${query}%`;
  const rawLimit = Number(url.searchParams.get("limit") || 250);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.trunc(rawLimit), 500)) : 250;
  const warnings = [];
  const assetOrigin = "https://assets.devilndove.com";
  const assetPrefix = "Itemsforsale";

  let items = [];
  let authority = "empty";

  if (db) {
    try {
      const searchWhere=query?`
              AND (
                LOWER(COALESCE(c.name, '')) LIKE ? OR LOWER(COALESCE(c.category, '')) LIKE ?
                OR LOWER(COALESCE(c.subcategory, '')) LIKE ? OR LOWER(COALESCE(c.item_type, '')) LIKE ?
                OR LOWER(COALESCE(c.short_description, '')) LIKE ? OR LOWER(COALESCE(c.notes, '')) LIKE ?
              )`:'';
      const searchBindings=query?[like,like,like,like,like,like]:[];
      const richSql=`
        SELECT c.catalog_item_id,c.source_key,c.slug,c.name,c.category,c.subcategory,c.item_type,c.short_description,c.notes,c.image_url,c.source_record_json,c.updated_at
        FROM catalog_items c
        LEFT JOIN public_display_priorities d
          ON d.surface_key=? AND d.record_type='creation' AND d.record_id=c.catalog_item_id
        WHERE c.item_kind='creation' AND COALESCE(c.visible_public,1)=1 AND COALESCE(c.status,'active')='active'
          ${searchWhere}
        ORDER BY COALESCE(d.is_pinned,0) DESC,COALESCE(d.priority_rank,9999) ASC,COALESCE(c.sort_order,0) ASC,LOWER(COALESCE(c.name,'')) ASC
        LIMIT ?`;
      let result;
      try{
        result=await db.prepare(richSql).bind(surface,...searchBindings,limit).all();
      }catch{
        const plainWhere=query?`
          AND (LOWER(COALESCE(name,'')) LIKE ? OR LOWER(COALESCE(category,'')) LIKE ? OR LOWER(COALESCE(subcategory,'')) LIKE ?
            OR LOWER(COALESCE(item_type,'')) LIKE ? OR LOWER(COALESCE(short_description,'')) LIKE ? OR LOWER(COALESCE(notes,'')) LIKE ?)`:'';
        result=await db.prepare(`
          SELECT catalog_item_id,source_key,slug,name,category,subcategory,item_type,short_description,notes,image_url,source_record_json,updated_at
          FROM catalog_items
          WHERE item_kind='creation' AND COALESCE(visible_public,1)=1 AND COALESCE(status,'active')='active'
            ${plainWhere}
          ORDER BY COALESCE(sort_order,0) ASC,LOWER(COALESCE(name,'')) ASC LIMIT ?`).bind(...searchBindings,limit).all();
        warnings.push("display_priority_join_unavailable_plain_query_used");
      }
      if (result?.success === false || !Array.isArray(result?.results)) throw new Error("Invalid D1 result");
      const rows = normalizeResults(result);

      items = rows.map((row) => {
        let source = {};
        try {
          source = row.source_record_json ? JSON.parse(row.source_record_json) : {};
        } catch {
          source = {};
        }
        return normalizeCreationItem(source, row, {
          asset_origin: assetOrigin,
          asset_prefix: assetPrefix,
        });
      });
      authority = "d1";
    } catch (error) {
      warnings.push("d1_creation_read_failed");
      await captureRuntimeIncidentSafely(env, request, {
        incident_scope: "public_catalog",
        incident_code: "creations_d1_read_failed",
        severity: "warning",
        message: "Creations D1 read failed. Public JSON fallback was used.",
        details: {
          error: error?.message || "Unknown D1 error.",
          query,
          limit,
        },
      });
    }
  } else {
    warnings.push("d1_binding_unavailable");
  }

  if (authority !== "d1") {
    const fallback = await loadJsonFallback(request, assetOrigin, assetPrefix);

    if (fallback.items.length) {
      items = query
        ? fallback.items.filter((item) => JSON.stringify(item).toLowerCase().includes(query)).slice(0, limit)
        : fallback.items.slice(0, limit);

      authority = items.length ? "json_fallback" : authority;
      if (authority === "json_fallback") warnings.push("json_fallback_used");
    } else if (fallback.error) {
      warnings.push("json_fallback_unavailable");
      await captureRuntimeIncidentSafely(env, request, {
        incident_scope: "public_catalog",
        incident_code: "creations_json_fallback_failed",
        severity: "error",
        message: "Creations JSON fallback could not be loaded.",
        details: {
          error: fallback.error,
          query,
          limit,
        },
      });
    }
  }

  const filter_groups = {
    categories: Object.entries(
      items.reduce((acc, item) => {
        const key = normalizeText(item.category || item.section);
        if (!key) return acc;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {})
    )
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    types: Object.entries(
      items.reduce((acc, item) => {
        const key = normalizeText(item.subcategory || item.type || item.item_type);
        if (!key) return acc;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {})
    )
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    materials: facetCounts(items, itemMaterials),
    processes: facetCounts(items, itemProcesses),
    localities: facetCounts(items, itemLocalities),
  };

  return json({
    ok: true,
    asset_origin: assetOrigin,
    asset_prefix: assetPrefix,
    items,
    fallback_used: authority === "json_fallback",
    diagnostics: {
      warnings,
      query,
      limit,
    },
    summary: {
      total_items: items.length,
      query,
      authority,
    },
    filter_groups,
  });
}
