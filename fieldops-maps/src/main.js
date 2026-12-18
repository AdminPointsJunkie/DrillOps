import './password-controls.css';
import {editPinLabel} from './pin-label.js';
import {installLabelFieldControls,readLabelFields} from './label-fields.js';
import {updatedFieldTypes} from './table-columns.js';
import {installFileDropOverlay} from './file-drop-overlay.js';
import {deleteMapCompletely} from './map-deletion.js';
import {openBulkLayerStyle} from './bulk-layer-style.js';
import {captureMapPreview} from './map-preview.js';
import {analyzeCSVRows} from './geo.js';
import {mergeSelectedFeatures,mergeableType} from './layer-merge.js';
import {renameGroupInline} from './group-rename.js';
import {installSingleSession} from './single-session.js';
import {openProjectSharing,createProjectDialog} from './project-sharing.js';
import {cloudDEMLayer} from './cloud-dem-layer.js';
import {configureToolbarIcons,openShortcutGuide} from './compact-toolbar.js';
import {installPhotoLocations} from './photo-locations.js';
import {routeMapFiles} from './photo-drop.js';
import {pinScope} from './photo-location-model.js';
import {releaseLayerRenderers} from './layer-renderers.js';
import {draftLayers} from './draft-projects.js';
import {readSavedVector} from './saved-vector.js';
import {installMap3D} from './map-3d.js';
import './map-3d.css';
import {spreadsheetFile,encodeTable,restoreTable} from './workbook.js';
import {rememberDrop,openWorkbook} from './workbook-import.js';
import {createSpreadsheetSync} from './spreadsheet-sync.js';
import './spreadsheet-link.css';
import {mergeVectorEdits,mergeVectorWithReview} from './fieldops-sync.js';
import {resolveEditConflicts} from './field-edit-conflicts.js';
import './field-edit-conflicts.css';
import './cad-references.css';
import {createReferenceResolver} from './cad-reference-dialog.js';
import {installLayerControl} from './layer-control.js';
import {installLayerReorder} from './layer-reorder.js';
import {installSocialAuth} from './social-auth.js';
import {openLayerExport} from './layer-export.js';
import {createLibraryFavourites} from './library-favourites.js';
import './data-library.css';
import {createWorkspaceLibrary} from './workspace-layer-library.js';
import {installSupportingFiles} from './supporting-files.js';
import './supporting-files.css';
import './document-signing.css';
import {configureAppearance} from './appearance.js';
import {openNumberFormats} from './number-format-ui.js';
import {openShareMap} from './share-map.js';
import {openStyleLibrary} from './style-library.js';
import {reuseImportSettings} from './data-replacement.js';
import {confirmReplacement,showDataVersions} from './data-replacement-ui.js';
import {openPasteUpload} from './paste-upload.js';
import {installAccountProfile} from './account-profile.js';
import {installLayerBin} from './layer-bin.js';
import {isArchiveFile,isLocalGeoTIFF,assertCloudFile,cloudLayout} from './data-policy.js';
import {releaseCache} from './release-cache.js';
import {createAnalyticsMeter} from './analytics-meter.js';
import {installSidebarToggle} from './sidebar-toggle.js';
import './invite-dialog.css';
import {installProjectHome} from './project-home.js';
import {bindLineDistance} from './line-distance.js';
import {installToolMenus} from './tool-menus.js';
import {openAnalysis} from './analysis-ui.js';
import './lidar.css';
import {installMapComponents} from './map-components.js';
import {openDataLibrary} from './data-library.js';
import {addLayerToLibrary} from './add-layer-to-library.js';
import {openRoute} from './route-ui.js';
import {openPipeline} from './pipeline-ui.js';
import {installFeatureExtract} from './feature-extract.js';
import {installMapSelection} from './map-selection.js';
import {confirmRemoveHiddenPoints,hiddenByKML} from './hidden-points.js';
import {createSelectionDeletion} from './selection-delete.js';
import {editFeatureAttributes} from './feature-attributes.js';
import {toolDialog} from './explore-dialogs.js';
import {openCloudImport} from './cloud-import.js';
import {openURLUpload} from './upload-url.js';
import {joinRows} from './table-join.js';
import {mapCoordinates} from './map-coordinates.js';
import {installMapContext} from './map-context.js';
import {installMapCompare} from './map-compare.js';
import './map-compare.css';
import {pastedFeatures} from './map-paste.js';
import {splitDXFSections} from './dxf-sections.js';
import {registerUpload} from './upload-meter.js';
import {reportWebDevice} from './device-reporting.js';
import './explore.css';
import {installMapExplorer} from './map-explorer.js';
import {featureInfo,featureBounds} from './explore-data.js';
import {locationFilesPanel,addLocationFiles,removeLocationFile,attachmentPaths} from './location-files.js';
import {installFieldTools,annotationLayer,editAnnotation} from './field-tools.js';
import {publishedProjects,publishedLayers} from './published-projects.js';
import {openAttributeStyle} from './attribute-style-dialog.js';
import {readAuthLink,installPasswordSetup} from './password-setup.js';
import {installAccounts} from './accounts.js';
import {installPlatformAdmin} from './platform-admin.js';
import {installStorageUsage} from './storage-usage.js';
import './platform-admin.css';
import {installSignupConsent} from './signup-consent.js';
import {installRegistration} from './registration.js';
import {createSaveStatus} from './save-status.js';
import {hasUnsyncedChanges,updateSyncWarning} from './sync-warning.js';
import {syncProjectRelease} from './operator-sync.js';
import {transferProject,CLOUD_FILE_LIMIT} from './cloud-transfer.js';
import {installSidebarResize} from './sidebar-resize.js';
import {orderPanes} from './pane-order.js';
import {pointLabels} from './point-labels.js';
import {cachedConversion} from './conversion-cache.js';
import {nodeId,flattenTree,parentGroup,removeNode,moveNode,normaliseTree,groupLayers,findNode,allGroups,ancestorGroups,ungroupNode,serialiseTree} from './layer-tree.js';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';
import './workspace.css';
import './workspaces.css';
import './workspace-settings-page.css';
import './tool-menus.css';
import './account-settings-page.css';
import './project-home.css';
import './home-folders.css';
import './map-workspace.css';
import './appearance.css';
import './layer-control.css';
import './ui-consistency.css';
import {installWorkspaceLayout} from './workspace-layout.js';
import {createClient} from '@supabase/supabase-js';
import {sessionLock} from './session-lock.js';
import {SUPABASE_URL,SUPABASE_KEY,LOCAL_TESTING} from './config.js';
import {xyzSettings,xyzLayer} from './xyz.js';
import {createLocalWorkspace} from './local-workspace.js';
import {gdal,inspect,convert,repairDXFLayer} from './importer.js';
import {errorText} from './geo.js';
import {importCRS,projectCRS} from './project.js';
import {installBasemaps} from './basemaps.js';
import {installProjectControls} from './project-controls.js';
import {installMapPresence} from './map-presence.js';
import {downloadMapData} from './viewer-data.js';
import {vectorStyle,pointMarker,styleControls,visibilityIcon} from './layer-style.js';
const authLink=readAuthLink(location.href);if(new URL(location.href).searchParams.has('auth_flow'))authLink.error=null;
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=(name)=>({layers:'▱',plus:'＋',upload:'↑',close:'×',refresh:'↻',locate:'◎',fit:'⤢',cloud:'☁',arrow:'→',check:'✓'}[name]||name);
let user=null,activeMap=null,layers=[],queue=[],crsList=[],busy=false,reviewIndex=null,preview=null;
let layerTree=[],layoutPending=0,layoutSave=Promise.resolve();
let layerControl=null,spreadsheetSync=null;
let mapPresence=null,projectControls=null,homeUI=null,toolMenus=null,mapComponents=null,workspaceLayout=null,workspaceContext=null,currentWorkspace=null;
let mapContext=null,mapComparison=null,supportingFiles=null,scene3D=null,photoLocations=null;
let authReady=false,mapEditing=false;
const analyticsMeter=LOCAL_TESTING?null:createAnalyticsMeter({origin:SUPABASE_URL,context:()=>({userId:user?.id,workspaceId:currentWorkspace?.id})});
const db=LOCAL_TESTING?createLocalWorkspace():createClient(SUPABASE_URL,SUPABASE_KEY,{auth:navigator.locks?{lock:sessionLock}:{},global:{fetch:analyticsMeter.fetch}});
const appearance=configureAppearance({root:document.documentElement,storage:localStorage,media:matchMedia('(prefers-color-scheme: dark)'),save:async(value,owner)=>{if(!owner||LOCAL_TESTING)return;const current=await db.auth.getUser();if(current.error||current.data.user?.id!==owner.id)throw Error('Sign-in changed');const {error}=await db.auth.updateUser({data:{appearance:value}});if(error)throw error;}});

if(!LOCAL_TESTING){setInterval(()=>void analyticsMeter.flush(db),15000);document.addEventListener('visibilitychange',()=>{if(document.hidden)void analyticsMeter.flush(db);});}
let explorer=null,fieldTools=null,geometryEditor=null,geometryEditingId=null,featureExtract=null,mapSelection=null;
const isPermissionReadOnly=()=>!LOCAL_TESTING&&!!user&&(!workspaceContext||!currentWorkspace||!['owner','admin','editor'].includes(currentWorkspace.role));
const isReadOnly=()=>isPermissionReadOnly()||!!activeMap&&!mapEditing;
const isAdmin=()=>LOCAL_TESTING||!!user&&!!workspaceContext&&(workspaceContext.platform_admin||['owner','admin'].includes(currentWorkspace?.role));
const canEditLayer=l=>!isReadOnly()&&(!l?.metadata?.annotation||isAdmin());
let syncing=false,syncDirty=false,syncError=false,draftSaving=false;const saves=createSaveStatus(refreshSaveStatus,()=>{markSyncDirty();});
function markSyncDirty(){syncDirty=true;if(activeMap)activeMap._unsynced=true;}
const rendered=new Map();const colours=['#147d72','#c17d28','#6c61aa','#ce6359','#3087ba'];
$('#app').innerHTML=`
<header><a class="brand" href="/maps/"><span>DrillOps <span class="brand-maps">FieldMaps</span><small>DRILLOPS ECOSYSTEM</small></span></a><div class="header-context"><span class="status-dot"></span><span id="cloud-state">Workspace</span></div><button id="browser-projects" class="subtle" hidden>Import browser maps</button><button id="account-profile" class="subtle" hidden>Account settings</button><button id="set-password" class="subtle" hidden>Set password</button><button id="workspace-invitations" class="subtle" hidden>Invitations</button><button id="platform-admin" class="subtle" hidden>Platform admin</button><button id="people" class="subtle" hidden>People &amp; access</button><span id="coming-soon" class="subtle" ${LOCAL_TESTING?'hidden':''}>Coming soon</span><button id="account" class="subtle" ${LOCAL_TESTING?'hidden':''}>Sign in <span>↗</span></button></header>
<main><aside id="sidebar"><div class="company-switcher" hidden><label>PROJECT<select id="company-select" aria-label="Project"></select></label><small id="company-role"></small><button id="storage-usage-button" class="subtle" hidden>Account usage</button></div><div class="workspace-label">MAPS</div><div class="map-picker"><select id="map-select" aria-label="Map"><option value="">Unsaved map</option></select><span id="map-sync-warning" class="map-sync-warning" role="img" tabindex="0" hidden aria-label="Saved changes have not been synced" title="Saved changes have not been synced. Use SYNC to update the published map."><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 4.5 2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 4.5a2 2 0 0 0-3.4 0Z"/><path d="M12 9v5m0 3h.01"/></svg></span><button id="project-settings" class="square" title="Map settings" aria-label="Map settings" disabled><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 3-.6 2.3-2 .9-2.2-.6-2 3.4 1.6 1.7v2.6L2.2 15l2 3.4 2.2-.6 2 .9L9 21h4l.6-2.3 2-.9 2.2.6 2-3.4-1.6-1.7v-2.6L19.8 9l-2-3.4-2.2.6-2-.9L13 3z"/><circle cx="11" cy="12" r="3"/></svg></button><button id="new-map" class="square" title="New map" aria-label="New map">＋</button></div><p id="project-default" class="field-note">No default CRS set</p><div class="sync-controls"><div><span id="save-status" role="status" aria-live="polite">Sign in to save</span><small id="sync-status"></small></div><button id="retry-save" class="small-button" hidden>Retry</button><button id="save-draft" class="secondary" disabled title="Save draft without publishing to the phone app">SAVE</button><button id="sync-project" class="primary" disabled title="Save and publish this map for read-only operator access">SYNC</button></div><div class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="Upload GIS files"><div class="upload-symbol">↑</div><strong>Bring your layers together</strong><p>Drop GIS files here, or <u>browse files</u></p><span>GIS · Spreadsheets · GPS · Rasters · Archives</span></div><button id="add-xyz" class="secondary add-xyz">＋ Add XYZ tile link</button><input type="file" id="files" multiple hidden><div id="import-job" class="import-job" role="status" aria-live="polite" hidden></div><div id="queue"></div><div class="tabs"><span class="active">Layers <b id="layer-count">0</b></span><button id="new-group" title="New layer group">＋ Group</button><button id="refresh">↻ Refresh</button><button id="recently-deleted" title="Recently deleted" aria-label="Recently deleted"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg></button></div><div id="layers"></div><div class="sidebar-bottom"><span class="mini-icon">▧</span><div><strong>Built for the field</strong><p>${LOCAL_TESTING?'Saved on this device. No account needed.':'Save to your account. Open on your phone.'}</p></div></div></aside><div id="sidebar-resizer" role="separator" aria-label="Resize layers sidebar" aria-orientation="vertical" aria-controls="sidebar" tabindex="0" title="Drag to resize sidebar · double-click to reset"></div>
<section class="map-area"><div id="map"></div><div class="map-title"><h1 id="map-name">Untitled map</h1><p id="map-subtitle">A clear view of all your spatial data.</p></div><div class="basemap-picker"><label for="basemap">View</label><select id="basemap" aria-label="Basemap"><option value="street">Street</option><option value="satellite">Satellite</option><option value="hybrid">Hybrid</option></select></div><div class="map-tools"><button id="mobile-layers" class="square" aria-label="Toggle layers">▱</button><button id="fit" class="square" aria-label="Fit all layers" title="Fit all layers">⤢</button><button id="locate" class="square" aria-label="Show my location" title="Show my location">◎</button><button id="open-compare" class="square" title="Compare layers" aria-label="Compare layers" aria-pressed="false">◧</button><button id="open-table" class="square" title="Attribute table" aria-label="Attribute table">▦</button><button id="open-search" class="square" title="Find location" aria-label="Find location">⌕</button><button id="open-filter" class="square" title="Filter features" aria-label="Filter features">⏷</button><button id="open-drawing" class="square" title="Draw and edit layers" aria-label="Draw and edit layers">✍</button><button id="open-measure" class="square" title="Measure distance or area" aria-label="Measure distance or area">↔</button><button id="open-annotation" class="square" title="Add annotation" aria-label="Add annotation" hidden>✎</button><button id="identify" class="square" aria-label="Feature information" title="Feature information" aria-pressed="false">i</button><button id="help" class="square" aria-label="Import help" title="Import help">?</button></div><section id="feature-info" class="feature-info" aria-label="Feature information panel" hidden><div class="info-heading"><strong id="feature-info-title">Feature information</strong><button id="close-info" aria-label="Close feature information">×</button></div><div id="feature-info-content">Click a point, line or shape on the map to inspect its attributes.</div></section><div id="empty-map"><span class="empty-icon">▱</span><h2>Your map starts here.</h2><p>Add a survey, a boundary, or an entire map.<br>We’ll help put every layer in the right place.</p><button id="add-files" class="primary">＋ Add your first layers</button><small>Review coordinates before anything is saved.</small></div><div class="map-bottom"><div class="basemap-label"><span class="status-dot"></span> <span id="basemap-name">OpenStreetMap</span> <span class="divider">|</span> <span id="coordinate-system">EPSG:4326 · WGS 84</span></div><span id="coordinates">Move across the map to see coordinates</span></div></section></main>
<div id="toast" role="status" aria-live="polite" hidden></div>
<dialog id="password-dialog"><form id="password-form"><div class="dialog-heading"><h2>Set your password</h2><button type="button" class="square" data-close="password-dialog" aria-label="Close password settings">×</button></div><p class="field-note">Choose your password for future sign-ins.</p><label>New password<input id="new-password" type="password" minlength="12" required autocomplete="new-password"></label><label>Confirm password<input id="confirm-password" type="password" minlength="12" required autocomplete="new-password"></label><div id="password-error" class="error" role="alert"></div><div class="dialog-actions"><button id="save-password" class="primary" type="submit">Save password</button></div></form></dialog><dialog id="browser-import"><form id="browser-import-form"><div class="dialog-heading"><h2>Import browser maps</h2><button type="button" class="square" data-close="browser-import" aria-label="Close browser import">×</button></div><p class="field-note">Copy a map from this browser to your signed-in account. The browser copy stays intact. Cloud storage currently accepts files up to 50 MB each.</p><label>Browser map<select id="browser-project"></select></label><div id="browser-import-status" role="status"></div><div class="dialog-actions"><button type="submit" id="browser-import-submit" class="primary">Copy to my account</button></div></form></dialog><dialog id="review"><form id="review-form"><div class="dialog-heading"><div><span class="eyebrow">IMPORT REVIEW</span><h2 id="review-title">Review layer</h2></div><button type="button" class="square" data-close="review" aria-label="Close review">×</button></div><div id="review-summary" class="info-strip"></div><section id="cad-review" class="notice" hidden><strong>DWG import · Beta</strong><p>Imports drawable model-space geometry and the linked DWGs you selected. CAD tables and specialised objects may be missing. Confirm the coordinate system and check the map preview.</p><details id="cad-diagnostics" hidden><summary>Conversion details</summary><pre id="cad-warnings" style="white-space:pre-wrap;max-height:160px;overflow:auto"></pre></details></section><label>Layer name<input id="layer-name" required maxlength="160"></label><label>Source coordinate system <span class="required">Required</span><input id="crs-search" placeholder="Search EPSG number or description…" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="crs-results"></label><div id="crs-results" role="listbox" hidden></div><div id="crs-selected" class="selected-crs"></div><p id="import-crs-note" class="field-note"></p><button type="button" id="use-embedded" class="secondary" hidden>Use file CRS instead</button><div id="image-fields" hidden><p>Place this image annotation on the map. It is not a georeferenced raster.</p><div class="form-grid"><label>Longitude<input id="image-lng" type="number" step="any"></label><label>Latitude<input id="image-lat" type="number" step="any"></label><label>Width (metres)<input id="image-width" type="number" min="1" max="1000000" value="100"></label><label>Rotation (degrees)<input id="image-rotation" type="number" step="any" value="0"></label></div><button type="button" id="image-gps" class="secondary" hidden>Move to photo GPS location</button></div><div id="csv-fields" class="form-grid" hidden><label>Place rows using<select id="table-mode"><option value="coordinates">Coordinate columns</option><option value="join">Join to an existing layer</option></select></label><div id="join-fields" hidden><label>Existing layer<select id="join-layer"></select></label><label>Layer match column<select id="join-feature-key"></select></label><label>Table match column<select id="join-row-key"></select></label><p>Creates a new layer with the existing geometry and matching table columns prefixed with table_. The existing layer stays intact.</p></div><label>X / longitude / easting<select id="csv-x"></select></label><label>Y / latitude / northing<select id="csv-y"></select></label><label class="csv-skip"><input type="checkbox" id="csv-skip-invalid" checked> Skip invalid rows</label><p class="field-note">Safe coordinate formatting is cleaned automatically. Skipped rows are listed after import.</p></div><label>Height reference<select id="vertical"><option selected>RL</option><option>Unknown</option><option>AHD — Australian Height Datum</option><option>Ellipsoidal height</option><option>Local survey height</option><option>Other — recorded in source</option></select></label><p class="field-note">Heights are preserved as supplied. This version does not transform vertical datums.</p><details><summary>Advanced coordinates & local grids</summary><label>Custom CRS definition (WKT or PROJ)<textarea id="custom-crs" rows="2" placeholder="Optional: overrides the selected EPSG system"></textarea></label><label>Source coordinate epoch<input id="epoch" type="number" step="0.001" min="1900" max="2200" placeholder="For example, 2020.0"></label><label>Explicit PROJ transformation pipeline<textarea id="pipeline" rows="2" placeholder="Optional: expert-supplied operation"></textarea></label><label>Local-grid control points<textarea id="gcps" rows="3" placeholder="localX, localY, targetX, targetY&#10;At least 3 non-collinear points"></textarea></label><p class="field-note">Target X/Y must use your selected source CRS. A first-order fit positions local CAD or vector coordinates; verify against known points. Advanced settings apply to vectors.</p></details><div class="notice">Confirm the datum and zone, then check the map preview. Missing transformation grids can prevent import. Display alignment is not a survey-accuracy certification.</div><div id="review-error" class="error" role="alert"></div><div class="dialog-actions"><button type="button" id="preview-layer" class="secondary">Preview on map</button><button type="submit" id="import-layer" class="primary">Import layer →</button></div></form></dialog>
<dialog id="xyz-dialog"><form id="xyz-form"><div class="dialog-heading"><h2 id="xyz-title">Add XYZ tiles</h2><button type="button" class="square" data-close="xyz-dialog" aria-label="Close XYZ tiles">×</button></div><label>Layer name<input id="xyz-name" required maxlength="160" placeholder="e.g. Site aerial imagery"></label><label>XYZ tile URL<input id="xyz-url" required type="text" spellcheck="false" placeholder="https://example.com/tiles/{z}/{x}/{y}.png"></label><p class="field-note">Paste a Web Mercator (EPSG:3857) XYZ image tile link, including {z}, {x} and {y}. Optional {s} subdomains and {r} retina suffix are supported. Tiles load directly from your provider; this does not upload a GeoTIFF.</p><label>Attribution<input id="xyz-attribution" maxlength="500" placeholder="Provider credit / copyright"></label><div class="form-grid"><label>Minimum zoom<input id="xyz-min" type="number" min="0" max="22" value="0" required></label><label>Maximum native zoom<input id="xyz-max" type="number" min="0" max="22" value="19" required></label></div><p class="field-note">Use the zoom range supplied by your provider. Show on map returns to the map position where you added the link. URL keys are saved with the map; use browser-safe keys only.</p><div id="xyz-error" class="error" role="alert"></div><div class="dialog-actions"><button id="xyz-submit" class="primary" type="submit">Add tiles</button></div></form></dialog><dialog id="auth"><form id="auth-form"><div class="dialog-heading"><div><span class="eyebrow">YOUR SHARED WORKSPACE</span><h2>Take your maps with you.</h2></div><button type="button" class="square" data-close="auth" aria-label="Close sign in">×</button></div><p>Use the same account on your computer and phone to access your saved maps.</p><label>Email<input type="email" id="email" required autocomplete="email"></label><label>Password<input type="password" id="password" minlength="8" required autocomplete="current-password"></label><div id="auth-error" class="error" role="alert"></div><div class="dialog-actions"><button id="email-link" type="button" class="secondary">Email sign-in link</button><button type="submit" class="primary">Sign in →</button></div></form></dialog>
<dialog id="name-dialog"><form id="name-form"><div class="dialog-heading"><h2 id="project-dialog-title">New map</h2><button type="button" class="square" data-close="name-dialog" aria-label="Close map settings">×</button></div><label>Map name<input id="new-name" required maxlength="160" placeholder="e.g. Ironbark exploration"></label><label>Default coordinate system<input id="project-crs" list="project-crs-options" autocomplete="off" placeholder="Search EPSG number or name (optional)"></label><datalist id="project-crs-options"></datalist><p class="field-note">Used when an imported file has no coordinate system. You can change it when reviewing an import.</p><div id="project-error" class="error" role="alert"></div><div class="dialog-actions"><button type="button" id="delete-project" class="secondary danger" hidden>Delete map</button><button type="submit" id="save-project" class="primary">Save map</button></div></form></dialog>
<dialog id="group-dialog"><form id="group-form"><div class="dialog-heading"><h2 id="group-title">New group</h2><button type="button" class="square" data-close="group-dialog" aria-label="Close group">×</button></div><label>Group name<input id="group-name" required maxlength="100" placeholder="e.g. Survey or Imagery"></label><div class="dialog-actions"><button class="primary" type="submit">Save group</button></div></form></dialog><dialog id="help-dialog"><div class="dialog-heading"><h2>From file to field</h2><button class="square" data-close="help-dialog" aria-label="Close help">×</button></div><ol><li>${LOCAL_TESTING?'Create a map without signing in. Maps stay in this browser.':'Sign in and create a map.'} Set its default CRS in Map settings, then switch maps using the selector.</li><li>Choose Street, Satellite or Hybrid from the View selector.</li><li>Add files together. For shapefiles, include .shp, .shx, .dbf and .prj, or upload a ZIP.</li><li>Review each layer. Search by EPSG code or description, or keep the embedded definition.</li><li>Preview its location, then import. ${LOCAL_TESTING?'Save in this browser to keep working after a refresh.':'Sign in to save to Supabase and open it on another device.'}</li></ol><p>Up to ${LOCAL_TESTING?'250 MB per GeoTIFF, 50 MB per other file':'50 MB per file for cloud storage'}, 25 files and 300 MB per batch, and 20,000 features per vector layer. Images and PDFs are limited to 20 MB each. GeoTIFFs remain local to this session and are never uploaded or published. Raster imports run in the background after review; keep the tab open until complete. Raster display previews are reduced to 1,536 pixels on the longest side; originals are retained when saved.</p><p>KML, KMZ and ZIP archives containing KML support points, lines and polygons, including names and descriptions. KML files may be inside folders within the archive. Names, folder paths, colours, line widths and visibility are retained. All placemarks in each KML document import together. Use the 2D / 3D switch to orbit original model geometry over terrain and satellite imagery. The 2D map uses a plan view; original geometry and heights are retained. Embedded icons, image overlays, tours and network links are not displayed.</p><p><a href="/maps/file-types.html" target="_blank" rel="noopener">Supported file types and current limits ↗</a>. Images and PDFs without world files become image annotations. Use their layer settings to move, resize and rotate them.</p><p>Refresh retrieves saved changes. Offline downloads, live collaboration, survey-grade vertical transformations, and large-raster tiling are not yet included.</p></dialog>`;
const layerSearch=document.createElement('label');layerSearch.className='layer-search';layerSearch.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg><input type="search" aria-label="Find a layer" placeholder="Find a layer…">';$('#layers').before(layerSearch);
function filterLayerList(){const query=layerSearch.querySelector('input').value.trim().toLowerCase();for(const card of $('#layers').querySelectorAll('.layer-card'))card.hidden=!!query&&!card.querySelector('strong').textContent.toLowerCase().includes(query);for(const group of $('#layers').querySelectorAll('.layer-group')){group.hidden=!!query&&![...group.querySelectorAll('.layer-card')].some(c=>!c.hidden);const node=findNode(layerTree,group.dataset.group);group.querySelector('.group-contents').hidden=!!node?.collapsed&&!query;}$('#layers').querySelector('.layer-search-empty')?.remove();if(query&&!$('#layers').querySelector('.layer-card:not([hidden])')){const empty=document.createElement('p');empty.className='layer-search-empty';empty.textContent='No matching layers';$('#layers').append(empty);}}
layerSearch.querySelector('input').oninput=filterLayerList;
const collapseControls=document.createElement('button');collapseControls.type='button';collapseControls.className='collapse-layer-controls';collapseControls.textContent='Collapse controls';collapseControls.title='Collapse all layer controls';layerSearch.after(collapseControls);collapseControls.onclick=()=>{expandedLayerRows.clear();renderLayers();};
const map=L.map('map',{zoomControl:false,preferCanvas:true}).setView([-25.5,134],4);
installSidebarResize($('#sidebar-resizer'),$('#sidebar'),()=>map.invalidateSize({pan:false,debounceMoveend:true}));
const basemapControl=installBasemaps(L,map,$('#basemap'),$('#basemap-name'));
L.control.zoom({position:'bottomright'}).addTo(map);let mapScale=L.control.scale({position:'bottomleft',imperial:false}).addTo(map);document.addEventListener('fieldmaps-units-change',e=>{mapScale.remove();mapScale=L.control.scale({position:'bottomleft',imperial:e.detail==='imperial',metric:e.detail!=='imperial'}).addTo(map);for(const layer of layers)redrawLayer(layer);});
let coordinateRevision=0,coordinateTimer,lastCoordinate=null;
const coordinatesAt=at=>mapCoordinates(at,activeMap?.default_crs||'EPSG:4326',crsList,gdal);
function refreshCoordinateDisplay(){
 const revision=++coordinateRevision;clearTimeout(coordinateTimer);
 $('#coordinate-system').textContent=activeMap?.default_crs_label||activeMap?.default_crs||'EPSG:4326 · WGS 84';
 if(!lastCoordinate)return;
 $('#coordinates').textContent='Updating coordinates…';
 coordinateTimer=setTimeout(async()=>{try{const value=await coordinatesAt(lastCoordinate);if(revision===coordinateRevision){$('#coordinates').textContent=value.text;$('#coordinates').title=value.label+' · '+value.axes;}}catch(error){if(revision===coordinateRevision){$('#coordinates').textContent='Coordinates unavailable';$('#coordinates').title=error.message;}}},100);
}
map.on('mousemove',e=>{lastCoordinate=e.latlng;refreshCoordinateDisplay();});
fetch(import.meta.env.BASE_URL+'crs.json').then(r=>r.json()).then(r=>{crsList=r;renderProjectCRS();refreshCoordinateDisplay();}).catch(()=>toast('The EPSG catalogue could not load. Reload the page.'));
let toastTimer;function toast(msg){clearTimeout(toastTimer);$('#toast').textContent=msg;$('#toast').hidden=false;toastTimer=setTimeout(()=>$('#toast').hidden=true,6000);}
function setBusy(value,message){busy=value;refreshSaveStatus();$('#cloud-state').textContent=message||(LOCAL_TESTING?'Testing · saved in this browser':user?(workspaceContext?.platform_admin?'Platform admin':currentWorkspace?currentWorkspace.name+' · '+currentWorkspace.role:'Cloud workspace'):'Sign in to save maps');$('#files').disabled=value;}
function popup(feature,item){
 if(!item)return document.createElement('div');
 if(item.metadata?.spreadsheet_table)return featureInfo(item,feature,document);
 const content=featureInfo(item,feature,document);
 if(feature.geometry?.type==='Point'&&canEditLayer(item)){
  const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='Label pin…';button.onclick=()=>editPinLabel(feature,async next=>{
   if(!canEditLayer(item)||!layers.includes(item)||busy||syncing||geometryEditor?.active)throw Error('Finish the current operation or reopen this pin.');
   const index=item.fc.features.indexOf(feature);if(index<0)throw Error('This pin has changed. Select it again.');
   const fc={...item.fc,features:item.fc.features.map((f,i)=>i===index?next:f)},metadata={...item.metadata,style:{...item.metadata?.style,pinLabels:true}};
   setBusy(true,'Saving pin label…');try{await replaceLayer(item,{...item,fc,metadata},true);explorer?.select(item,index,false);toast('Pin label saved. Sync to publish it.');}finally{setBusy(false);}
  });content.prepend(button);
 }

 const change=async action=>{
  if(!canEditLayer(item)||!layers.includes(item))throw Error('This location is no longer editable.');
  if(busy||syncing||geometryEditor?.active)throw Error('Finish the current operation before changing attachments.');
  if(!item.saved||!activeMap||!user)throw Error('Save this layer to a map before attaching files.');
  setBusy(true,'Saving location attachments…');
  try{const index=await action(next=>replaceLayer(item,next));explorer.select(item,index,false);toast('Attachments saved. SYNC to publish changes.');}finally{setBusy(false);}
 };
 content.append(locationFilesPanel({document,layer:item,feature,canEdit:canEditLayer,
  upload:(files,progress)=>change(save=>addLocationFiles({db,layer:item,feature,files,userId:user.id,mapId:activeMap.id,local:LOCAL_TESTING,save,progress})),
  remove:file=>change(save=>removeLocationFile({layer:item,feature,path:file.path,save})),
  preview:async path=>{const {data,error}=await db.storage.from('gis-files').download(path);if(error)throw error;const url=URL.createObjectURL(data);setTimeout(()=>URL.revokeObjectURL(url),60000);return url;},
  download:async file=>{const {data,error}=await db.storage.from('gis-files').download(file.path);if(error)throw error;const url=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'})),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 }));return content;
}
function featureClicked(item,f,event){if(mapSelection?.active){if(event?.originalEvent)L.DomEvent.stopPropagation(event.originalEvent);mapSelection.select(item,item.fc.features.indexOf(f),event?.originalEvent);return;}if(featureExtract?.active){if(event?.originalEvent)L.DomEvent.stopPropagation(event.originalEvent);featureExtract.select(item,f);return;}const drawing=fieldTools?.drawing||geometryEditor?.active;const selecting=event?.originalEvent?.shiftKey||fieldTools?.selecting||geometryEditor?.selecting;if(drawing&&!selecting)return;if(drawing&&event?.originalEvent)L.DomEvent.stopPropagation(event.originalEvent);const index=item.fc.features.indexOf(f);if(explorer){explorer.select(item,index,false);return;}$('#feature-info-title').textContent=item.name;$('#feature-info-content').replaceChildren(popup(f,item));}
function makeLayer(item){if(item._load)return L.layerGroup();const pane=layerPane(item);if(item.metadata?.spreadsheet_table)return L.layerGroup();if(item.metadata?.cloud_dem)return cloudDEMLayer(L,item,toast,{pane});if(item.metadata?.xyz)return xyzLayer(L,item,message=>{if(!homeUI?.active&&layers.includes(item)&&isVisible(item))toast(message);},{pane});if(item.kind==='raster')return L.imageOverlay(item.url,[[item.bounds[1],item.bounds[0]],[item.bounds[3],item.bounds[2]]],{pane,opacity:item.opacity??0.8,interactive:true}).on('click',e=>{if(mapSelection?.active){L.DomEvent.stopPropagation(e.originalEvent);mapSelection.select(item,null,e.originalEvent);}});const fc={...item.fc,features:item.fc.features.filter(f=>!hiddenByKML(item,f)&&(!explorer||explorer.acceptFeature(item,f)))};if(item.metadata?.annotation)return annotationLayer(L,{...item,fc},{pane,onClick:(f,e)=>featureClicked(item,f,e)});const vector=L.geoJSON(fc,{pane,style:f=>vectorStyle(item,f),pointToLayer:(f,ll)=>pointMarker(L,item,ll,{pane},f),onEachFeature:(f,l)=>{bindLineDistance(l,f,item.metadata?.style?.distanceLabels,item.metadata?.style?.areaLabels);l.on('click',e=>featureClicked(item,f,e));}});if(item.metadata?.style?.endCaps)for(const f of fc.features){const lines=f.geometry?.type==='LineString'?[f.geometry.coordinates]:f.geometry?.type==='MultiLineString'?f.geometry.coordinates:[];for(const c of lines)if(c.length>1)for(const p of [c[0],c.at(-1)])L.circleMarker([p[1],p[0]],{pane,radius:5,color:item.color,weight:2,fillColor:'#fff',fillOpacity:item.opacity??.9,opacity:item.opacity??.9,interactive:false}).addTo(vector);}return vector;}
function redrawLayer(l){photoLocations?.refresh();const old=rendered.get(l.id);if(old)map.removeLayer(old);const next=makeLayer(l);rendered.set(l.id,next);if(isVisible(l))next.addTo(map);syncStack();}
function updateEmpty(){refreshSaveStatus();$('#empty-map').hidden=layers.length>0||!!preview||!!photoLocations?.hasContent();$('#layer-count').textContent=layers.length;$('#map-subtitle').textContent=layers.length?`${layers.length} layer${layers.length===1?'':'s'} · ${layers.filter(l=>l.saved).length} saved ${LOCAL_TESTING?'in this browser':'to your account'}`:'A clear view of all your spatial data.';}
function addLayer(item,refresh=true){restoreTable(item);layers.push(item);if(!flattenTree(layerTree).includes(item.id))layerTree.unshift(item.id);const ml=makeLayer(item);rendered.set(item.id,ml);if(isVisible(item))ml.addTo(map);if(refresh){renderLayers();updateEmpty();}}
function fit(){if(scene3D?.active){scene3D.fit();return;}const bounds=L.latLngBounds([]);for(const l of rendered.values())if(l.getBounds)bounds.extend(l.getBounds());if(preview)bounds.extend(preview.getBounds());if(bounds.isValid())map.fitBounds(bounds,{padding:[55,55],maxZoom:17});}
const expandedLayerRows=new Set();
function layerCard(l){return `<article class="layer-card ${expandedLayerRows.has(l.id)?'layer-expanded':''} ${l.metadata?.annotation?'annotation-card':''}" data-id="${l.id}" data-node="${l.id}"><div class="layer-top"><button class="drag-handle" draggable="true" data-drag="${l.id}" title="Drag to reorder" aria-label="Drag ${esc(l.name)}">⠿</button><button class="layer-visibility" data-action="visibility" aria-label="Toggle visibility for ${esc(l.name)}" aria-pressed="${l.visible!==false}" title="${l.visible!==false?'Hide':'Show'} layer">${visibilityIcon(l.visible!==false)}</button><span class="geometry-symbol" style="color:${l.color}">${l.kind==='raster'?'▧':'◇'}</span><div><strong title="${esc(l.name)}">${esc(l.name)}</strong><small>${l.metadata?.cloud_dem?'DEM elevation':l.metadata?.xyz?'XYZ tiles':l.kind==='raster'?(l.metadata?.image_annotation?'Image annotation':'Raster preview'):`${l.feature_count??l.fc?.features.length} features`} · ${isLocalGeoTIFF(l)?'Local only · not shared':l.saved?(LOCAL_TESTING?'Saved on this device':'Cloud saved'):'Unsaved'}</small></div><button data-action="expand-row" class="small-button" aria-label="Layer controls for ${esc(l.name)}" title="Layer controls" aria-expanded="${expandedLayerRows.has(l.id)}">${expandedLayerRows.has(l.id)?'▴':'▾'}</button><button data-action="settings" class="small-button" title="Layer settings" aria-label="Settings for ${esc(l.name)}">⚙</button><button data-action="zoom" class="small-button layer-zoom" aria-label="Show ${esc(l.name)} on map" title="Show on map"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/></svg></button></div><div class="layer-bottom">${l.kind==='raster'?`<label class="raster-opacity">Opacity<input type="range" min="0" max="1" step="0.05" value="${l.opacity??.8}" data-action="opacity" aria-label="Layer opacity"></label>`:''}${l.metadata?.xyz?'<button data-action="edit-xyz" class="small-button" title="Edit tile link">Edit tiles</button>':`<button data-action="export" class="small-button" title="${l.kind==='raster'?'Download preview':'Export layer'}" aria-label="Export ${esc(l.name)}">↓</button>`}${l.kind==='raster'&&l.metadata?.analysis?'<button data-action="rerun-analysis" class="small-button" title="Rerun analysis">⟳</button>':''}${!l.saved&&!isLocalGeoTIFF(l)?'<button data-action="save" class="save-chip">Save</button>':''}<button data-action="remove" class="small-button" title="Move to Recently deleted" aria-label="Move layer to Recently deleted">×</button></div>${layerOptionButtons(l)}${l.kind==='vector'&&!l.metadata?.annotation?styleControls(l):''}${organiseControls(l)}<div class="crs-tag">${esc(l.crsLabel||l.source_crs.match(/EPSG:\d+/)?.[0]||'Embedded CRS')} · ${esc(l.vertical_datum||'Height unknown')}</div></article>`;}

let selectedAnalysisSource=null;
$('#layers').addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;if(!b.closest('[data-id]'))return;const l=layers.find(l=>l.id===b.closest('[data-id]').dataset.id);if(!l)return;selectedAnalysisSource=l.id;const action=b.dataset.action;if(l.metadata?.cloud_dem&&(action==='dem-display'||b.dataset.layerOptions==='style'||action==='settings')){await openSavedCloudDEM(l).catch(e=>toast(errorText(e)));return;}if(action==='expand-row'){if(expandedLayerRows.has(l.id))expandedLayerRows.delete(l.id);else expandedLayerRows.add(l.id);const card=b.closest('[data-id]');card.classList.toggle('layer-expanded',expandedLayerRows.has(l.id));b.setAttribute('aria-expanded',String(expandedLayerRows.has(l.id)));b.textContent=expandedLayerRows.has(l.id)?'▴':'▾';return;}if(action==='number-format'&&canEditLayer(l)){const card=b.closest('[data-id]');openNumberFormats(l,async value=>{if(!layers.includes(l)||!canEditLayer(l))throw Error('Layer access changed');await changeLayerStyle({target:{closest:()=>card,dataset:{action:'numberFormats'},value}});explorer?.refresh();});return;}if(action==='style-library'){await editStyleLibrary(l).catch(e=>toast(errorText(e)));return;}if(action==='rerun-analysis'){runAnalysis(l.metadata.analysis.operation,l.metadata.analysis);return;}if(action==='replace-data'){await chooseReplacement(l);return;}if(action==='data-versions'){await showDataVersions(l,{db,canEdit:()=>canEditLayer(l)&&layers.includes(l),onRestore:version=>restoreLayerData(l,version)}).catch(e=>toast(errorText(e)));return;}if(action==='close-panel'){b.closest('[data-layer-panel]').hidden=true;for(const button of b.closest('[data-id]').querySelectorAll('[data-layer-options]'))button.setAttribute('aria-expanded','false');return;}if(action==='geometry'&&canEditLayer(l)){await openDrawing(l);return;}if(b.dataset.layerOptions){const card=b.closest('[data-id]'),name=b.dataset.layerOptions,opening=b.getAttribute('aria-expanded')!=='true';for(const button of $('#layers').querySelectorAll('[data-layer-options]'))button.setAttribute('aria-expanded',String(opening&&button===b));for(const panel of $('#layers').querySelectorAll('[data-layer-panel]'))panel.hidden=!(opening&&card.contains(panel)&&panel.dataset.layerPanel===name);return;}if(action==='settings'&&canEditLayer(l)){if(l.metadata?.annotation)openAnnotationSettings(l);else if(l.metadata?.manual)await openDrawing(l);else await openLayerSettings(l);}if(action==='edit-xyz')openXYZ(l);if(action==='visibility')await setVisibility(l,l.visible===false,b.closest('[data-id]'));if(action==='zoom'&&l._load){await l._load();redrawLayer(l);}if(action==='zoom'){const hidden=ancestorGroups(layerTree,l.id).filter(g=>g.visible===false);if(hidden.length){hidden.forEach(g=>g.visible=true);saveLayout();syncStack();}if(l.visible===false)await setVisibility(l,true,b.closest('[data-id]'));if(l.metadata?.xyz){const view=l.metadata.xyzView;map.setView(view.center,Math.max(view.zoom,l.metadata.xyz.minZoom));}else if(scene3D?.active){scene3D.zoomLayer(l);}else{const bounds=rendered.get(l.id).getBounds();if(bounds.isValid?.()===false)toast('No features match this layer’s filters. Reset the view or change the filters.');else map.fitBounds(bounds,{padding:[40,40],maxZoom:17});}}if(action==='remove'){try{await trashLayer(l);}catch(error){toast('Layer was not removed. '+errorText(error));}}if(action==='save')await saveLayer(l).catch(e=>toast(errorText(e)));if(action==='export'&&isPermissionReadOnly()&&activeMap?.map_settings?.allowDuplicate===false)return toast('The map owner has disabled copying map data.');if(action==='export'&&l._load){await l._load();redrawLayer(l);}if(action==='export'&&l.kind==='vector'){openLayerExport(l,{engine:gdal,catalogue:crsList,project:activeMap,onBusy:value=>setBusy(value,value?'Exporting layer…':'')});return;}if(action==='export'){const a=document.createElement('a');a.href=l.kind==='raster'?l.url:URL.createObjectURL(new Blob([JSON.stringify(l.fc)],{type:'application/geo+json'}));a.download=l.name+(l.kind==='raster'?'.png':'.geojson');a.click();if(l.kind!=='raster')setTimeout(()=>URL.revokeObjectURL(a.href),1000);}});
async function setVisibility(l,visible,card){
 const button=card.querySelector('[data-action=visibility]');button.innerHTML=visibilityIcon(visible);button.setAttribute('aria-pressed',String(visible));button.title=visible?'Hide layer':'Show layer';
 await changeLayerStyle({target:{closest:()=>card,dataset:{action:'visibility'},checked:visible}});
}
function layerPane(item){
 if(!item._pane)item._pane='data-'+crypto.randomUUID();
 if(!map.getPane(item._pane))map.createPane(item._pane).style.zIndex='599';
 return item._pane;
}
function isVisible(item){return item.id!==geometryEditingId&&item.visible!==false&&ancestorGroups(layerTree,item.id).every(group=>group.visible!==false);}
function syncStack(){
 const ids=flattenTree(layerTree).filter(id=>rendered.has(id));
 orderPanes(ids.map(id=>map.getPane(layers.find(l=>l.id===id)._pane)));
 ids.forEach(id=>{const l=layers.find(l=>l.id===id),ml=rendered.get(id);
  if(isVisible(l)&&l._load){if(!l._loading){l._loading=true;l._load().then(()=>{if(layers.includes(l))redrawLayer(l);else if(l.url)URL.revokeObjectURL(l.url);}).catch(e=>toast('Layer download failed: '+errorText(e))).finally(()=>l._loading=false);}return;}if(isVisible(l)){if(!map.hasLayer(ml))ml.addTo(map);}else if(map.hasLayer(ml))map.removeLayer(ml);
 });
 refreshLabels();explorer?.refresh();mapComparison?.refresh();
}
function refreshLabels(){scene3D?.refresh();const occupied=[],bounds=map.getBounds().pad(.1);for(const l of layers)if((isVisible(l)||mapComparison?.includes(l.id))&&l.kind==='vector'&&!l.metadata?.annotation)pointLabels(rendered.get(l.id),l,bounds,document,500,{map,occupied});}
map.on('moveend zoomend',refreshLabels);
function refreshSaveStatus(){
 const status=$('#save-status');if(!status)return;
 const needsSync=hasUnsyncedChanges(activeMap,{dirty:syncDirty,local:LOCAL_TESTING,readOnly:isPermissionReadOnly()});
 updateSyncWarning($('#map-sync-warning'),{pending:needsSync,syncing,error:syncError});
 const syncButton=$('#sync-project');syncButton.hidden=mapEditing||!activeMap||!user||isPermissionReadOnly();syncButton.disabled=LOCAL_TESTING||syncButton.hidden||busy||syncing||draftSaving||workspacePending()||saves.state().pending||!!projectControls?.saving;
 if(isReadOnly()){status.textContent=activeMap?(isPermissionReadOnly()?'Published · read only':'View mode'):'Choose a published map';$('#save-draft').disabled=true;$('#retry-save').hidden=true;$('#sync-status').textContent=needsSync?'Saved changes not synced':activeMap?.published_version?`SYNC version ${activeMap.published_version}`:'';return;}
 const state=saves.state(),unsaved=layers.some(l=>!l.saved&&!isLocalGeoTIFF(l)),failed=state.failed||layers.some(l=>l.saveError);
 status.textContent=syncing?'Syncing…':draftSaving?'Saving draft…':state.pending||layers.some(l=>l.saving)||layoutPending?'Saving…':failed?'Save failed':syncError?'Sync failed — retry SYNC':unsaved||queue.length?'Unsaved changes':!user?'Sign in to save':!activeMap?'Choose a map':LOCAL_TESTING?'Saved in this browser':'Saved';
 $('#retry-save').hidden=!failed;$('#retry-save').disabled=syncing||state.pending;
 $('#save-draft').disabled=!user||!activeMap||busy||syncing||draftSaving||queue.length>0||layers.some(l=>l.saving);
 const date=activeMap?.last_synced_at;
 $('#sync-status').textContent=!activeMap?'':date?`${needsSync?'Changes not synced · ':''}Last sync ${new Date(date).toLocaleString()}`:'Not synced to operators';
}
async function retrySaves(){await saves.retry();for(const l of layers.filter(l=>!isLocalGeoTIFF(l)&&(!l.saved||l.saveError)))await saveLayer(l);refreshSaveStatus();}
$('#retry-save').onclick=()=>retrySaves().catch(e=>toast('Save failed: '+errorText(e)));
$('#save-draft').onclick=async()=>{
 if(isReadOnly()||busy||syncing||draftSaving||!activeMap||!user||layers.some(l=>l.saving))return;
 if(geometryEditor?.pending||fieldTools?.pending)return toast('Save or discard drawing edits before saving the map.');
 if(queue.length)return toast('Finish or discard queued imports before saving the map.');
 draftSaving=true;setBusy(true,'Saving draft…');$('#sidebar').inert=true;
 try{await explorer?.saveVisibilityChanges();await retrySaves();await saves.flush();await saveLayout();await saves.flush();toast(LOCAL_TESTING?'Draft saved in this browser.':'Draft saved. Use SYNC when ready to publish to the phone app.');}
 catch(e){toast('Draft could not be saved. '+errorText(e));}
 finally{draftSaving=false;setBusy(false);$('#sidebar').inert=false;refreshSaveStatus();}
};
$('#sync-project').onclick=async()=>{
 if(LOCAL_TESTING||mapEditing||isPermissionReadOnly()||syncing||busy||draftSaving||projectControls?.saving||!activeMap||!user)return;
 if(workspacePending()||saves.state().pending)return toast('Finish saving edits with Done before syncing.');
 if(geometryEditor?.pending)return toast('Save or discard drawing edits before syncing.');
 if(queue.length)return toast('Finish or discard queued imports before syncing.');
 syncing=true;syncError=false;setBusy(true,'Syncing map…');$('#sidebar').inert=true;refreshSaveStatus();
 try{
  await saves.flush();
  const release=await syncProjectRelease(db,activeMap.id,user.id,message=>$('#save-status').textContent=message);
  activeMap.last_synced_at=release.published_at;activeMap.last_synced_revision=release.source_revision;activeMap.draft_revision=release.source_revision;syncDirty=false;activeMap._unsynced=false;
  toast(`SYNC complete — version ${release.version} is ready for assigned operators.`);
 }catch(e){syncError=true;toast('SYNC could not be confirmed. Click SYNC to retry safely. '+errorText(e));}
 finally{syncing=false;setBusy(false);$('#sidebar').inert=false;refreshSaveStatus();}
};
async function trashLayer(layer,{confirmed=false}={}){
 if(!canEditLayer(layer))throw Error('This layer is read only.');
 if(busy||syncing||geometryEditor?.pending||fieldTools?.pending||layoutPending||styleSaves.size||saves.state().pending||layers.some(l=>l.saving))throw Error('Finish the current edits and saves first.');
 if(!layer.saved&&!confirmed&&!window.confirm(`Remove unsaved layer “${layer.name}”? It has no saved copy to restore.`))return;
 setBusy(true,'Moving layer to Recently deleted…');
 try{
  if(layer.saved){const {error}=await db.rpc('maps_layer_bin',{p_workspace:currentWorkspace?.id,p_action:'trash',p_layer:layer.id});if(error)throw error;}
  mapSelection?.reset();explorer?.reset();mapComparison?.close();map.removeLayer(rendered.get(layer.id));rendered.delete(layer.id);layers=layers.filter(l=>l!==layer);removeNode(layerTree,layer.id);
  if(layer.url?.startsWith('blob:'))URL.revokeObjectURL(layer.url);
  renderLayers();await saveLayout();updateEmpty();markSyncDirty();refreshSaveStatus();
  toast(layer.saved?'Moved to Recently deleted for 30 days. SYNC to update the phone app.':'Unsaved layer removed.');
 }finally{setBusy(false);}
}
async function trashSelectedLayers(ids,groupId=null){
 const scope=analysisScope(),targets=[...new Set(ids)].map(id=>layers.find(l=>l.id===id)).filter(Boolean);
 if(!canCreate()||targets.some(l=>!canEditLayer(l)||l.saving))throw Error('Select editable layers and finish pending saves first.');
 if(!window.confirm(`Delete ${targets.length} layer${targets.length===1?'':'s'}${groupId?' and this group':''}? Saved layers can be restored from Recently deleted for 30 days. Unsaved layers cannot be restored.`))return;
 $('#sidebar').inert=true;let count=0;
 try{for(const layer of targets){if(scope!==analysisScope()||!layers.includes(layer))throw Error('Map or layer selection changed.');await trashLayer(layer,{confirmed:true});count++;}
  if(groupId){removeNode(layerTree,groupId);renderLayers();await saveLayout();}
  toast(`Deleted ${count} layer${count===1?'':'s'}. SYNC to update published maps.`);
 }catch(error){throw Error(`${count} layers deleted; remaining layers kept. ${errorText(error)}`);}finally{$('#sidebar').inert=false;}
}
function ungroupSelectedLayers(ids){
 if(!canCreate()||layoutPending||styleSaves.size||saves.state().pending||geometryEditor?.active||fieldTools?.pending)throw Error('Finish current edits and saves first.');
 const groups=new Set(ids.map(id=>parentGroup(layerTree,id)?.id).filter(Boolean));
 for(const id of groups)ungroupNode(layerTree,id);arrangementChanged();
 toast(`Ungrouped ${groups.size} group${groups.size===1?'':'s'}. All layers kept.`);
}
const layerBin=installLayerBin({db,getWorkspace:()=>currentWorkspace,getProjects:()=>maps,local:LOCAL_TESTING,isAdmin,canOpen:()=>{if(isReadOnly())return false;if(workspacePending()){toast('Finish pending edits and saves before opening Recently deleted.');return false;}return true;},onChanged:async(result,action)=>{if(action==='restore'){maps=await listMaps();if(activeMap?.id===result.map_id)await loadMap(result.map_id);toast('Layer restored. SYNC its map when ready to publish.');}}});
$('#recently-deleted').onclick=()=>layerBin.open();
function readLayout(){
 if(activeMap?.layer_layout)return activeMap.layer_layout;
 try{return JSON.parse(localStorage.getItem(`maps-layout:${user?.id}:${activeMap?.id}`)||'[]');}catch{return [];}
}
function saveLayout(){
 if(!activeMap||isReadOnly())return Promise.resolve();
 const project=activeMap,snapshot=structuredClone(LOCAL_TESTING?serialiseTree(layerTree):cloudLayout(layerTree,layers));if(JSON.stringify(project.layer_layout)===JSON.stringify(snapshot))return layoutSave;project.layer_layout=snapshot;layoutPending++;
 refreshSaveStatus();const task=saves.run(`layout:${project.id}`,async()=>{
  const{error}=await db.from('maps').update({layer_layout:snapshot}).eq('id',project.id);if(error)throw error;
 }).catch(e=>toast('Layer arrangement could not save: '+errorText(e))).finally(()=>{layoutPending--;refreshSaveStatus();});
 layoutSave=task;return task;
}
function replaceTreeId(oldID,newID){if(expandedLayerRows.delete(oldID))expandedLayerRows.add(newID);for(const l of layers){if(l.metadata?.analysis?.source_ids?.includes(oldID)){l.metadata={...l.metadata,analysis:{...l.metadata.analysis,source_ids:l.metadata.analysis.source_ids.map(id=>id===oldID?newID:id)}};if(l.saved)saves.run(`analysis-refs:${l.id}`,async()=>{const {error}=await db.from('layers').update({metadata:l.metadata}).eq('id',l.id);if(error)throw error;}).catch(e=>toast('Analysis settings need saving: '+e.message));}}mapComparison?.rekey(oldID,newID);const list=parentGroup(layerTree,oldID)?.children||layerTree;const i=list.indexOf(oldID);if(i!==-1)list[i]=newID;}
function layerOptionButtons(l){
 const svg=paths=>`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
 return `<div class="layer-option-buttons">${l.metadata?.cloud_dem?'<button type="button" data-action="dem-display" title="DEM display">DEM display</button>':''}${l.kind==='vector'&&!l.metadata?.annotation&&!l.metadata?.cloud_dem?'<button data-action="geometry" class="geometry-edit-button" title="Edit geometry" aria-label="Edit geometry">✍</button>':''}${l.kind==='vector'&&!l.metadata?.annotation&&!l.metadata?.cloud_dem?`<button type="button" data-layer-options="style" aria-expanded="false" aria-label="Style layer" title="Style layer">${svg('<path d="m14 4 6 6-9 9H5v-6zM12 6l6 6M4 22h16"/>')}</button>`:''}<button type="button" data-layer-options="organise" aria-expanded="false" aria-label="Organise layer" title="Organise layer">${svg('<path d="M3 6V3h6l2 3h10v15H3zM7 11h10M7 15h10"/>')}</button></div>`;
}
function organiseControls(l){return `<div class="organise-controls" data-layer-panel="organise" hidden><div class="organise-row"><button type="button" data-move="${l.id}" data-direction="-1" aria-label="Move ${esc(l.name)} up">↑ Up</button><button type="button" data-move="${l.id}" data-direction="1" aria-label="Move ${esc(l.name)} down">↓ Down</button></div><label>Group<select data-membership="${l.id}" aria-label="Group for ${esc(l.name)}"><option value="">Ungrouped</option>${allGroups(layerTree).map(g=>`<option value="${g.id}" ${g.children.includes(l.id)?'selected':''}>${esc([...ancestorGroups(layerTree,g.id),g].map(n=>n.name).join(' / '))}</option>`).join('')}</select></label></div>`;}
function renderLayers(){
 photoLocations?.refresh();
 const card=id=>{const l=layers.find(l=>l.id===id);return l?layerCard(l):'';};
 const renderNode=n=>typeof n==='string'?card(n):`<section class="layer-group" data-group="${n.id}"><div class="group-heading" data-group-drop="${n.id}" data-node="${n.id}"><button class="drag-handle" draggable="true" data-drag="${n.id}" aria-label="Drag group ${esc(n.name)}">⠿</button><button class="group-collapse" title="${esc(n.name)}" data-group-action="collapse" aria-expanded="${!n.collapsed}">${n.collapsed?'▸':'▾'} ${esc(n.name)}</button><button class="layer-visibility" data-group-action="visibility" aria-label="Toggle group ${esc(n.name)}" aria-pressed="${n.visible!==false}">${visibilityIcon(n.visible!==false)}</button><button type="button" data-group-action="remove" hidden>Ungroup</button><button data-group-action="move" title="Move to group" aria-label="Move group ${esc(n.name)} to another group">↳</button><button data-group-action="rename" title="Rename group" aria-label="Rename group ${esc(n.name)}">✎</button></div><div class="group-contents" ${n.collapsed?'hidden':''}>${n.children.map(renderNode).join('')}<div class="group-drop-zone" data-group-drop="${n.id}">Drop layers or groups here</div><div class="group-actions"><button data-move="${n.id}" data-direction="-1" aria-label="Move group ${esc(n.name)} up">↑</button><button data-move="${n.id}" data-direction="1" aria-label="Move group ${esc(n.name)} down">↓</button></div></div></section>`;
 $('#layers').innerHTML='<p class="order-hint">Top draws on top · drag ⠿ to arrange layers and groups</p>'+layerTree.map(renderNode).join('')+'<div class="root-drop-zone" data-root-drop="true">Drop here to move outside groups</div>';
 filterLayerList();syncStack();workspaceLayout?.refresh();layerControl?.refresh();mapComponents?.refresh();if(mapSelection?.active)mapSelection.refresh();
}
function arrangementChanged(){renderLayers();saveLayout();}
function moveGroupDialog(group){
 if(!canCreate())return;
 const scope=analysisScope(),options=allGroups(layerTree).filter(g=>g!==group&&!findNode(group.children,g.id));
 const d=toolDialog('Move group','<label>Move '+esc(group.name)+' to<select name="parent"><option value="">Outside all groups</option>'+options.map(g=>'<option value="'+esc(g.id)+'">'+esc([...ancestorGroups(layerTree,g.id),g].map(n=>n.name).join(' / '))+'</option>').join('')+'</select></label>');
 const select=d.querySelector('[name=parent]');select.value=parentGroup(layerTree,group.id)?.id||'';
 d.querySelector('form').onsubmit=e=>{e.preventDefault();if(scope!==analysisScope()||!canCreate()||findNode(layerTree,group.id)!==group||busy||layers.some(l=>l.saving))return;const target=select.value;if(moveNode(layerTree,group.id,target,target?'inside':'after'))arrangementChanged();d.close();};
}
function renameLayerGroup(group){return renameGroupInline({root:$('#layers'),group,onSave:arrangementChanged,canEdit:()=>canCreate()&&findNode(layerTree,group.id)===group});}
function renameLayer(layer){
 const scope=analysisScope(),valid=()=>scope===analysisScope()&&layers.includes(layer)&&canCreate()&&canEditLayer(layer)&&!layer.saving;
 if(!valid())return;
 const d=toolDialog('Rename layer','<label>Layer name<input name="name" maxlength="160" required></label>'),input=d.querySelector('[name=name]'),button=d.querySelector('[type=submit]');
 input.value=layer.name;button.textContent='Rename';input.focus();input.select();
 d.querySelector('form').onsubmit=async e=>{e.preventDefault();button.disabled=true;try{
  if(!valid())throw Error('Layer access changed.');const name=input.value.trim();if(!name)throw Error('Enter a layer name.');
  if(name!==layer.name){
   if(layer.saved)await saves.run(`rename:${layer.id}`,async()=>{const {error}=await db.from('layers').update({name}).eq('id',layer.id);if(error)throw error;});
   layer.name=name;if(scope===analysisScope()&&layers.includes(layer)){renderLayers();explorer?.refresh();}
  }
  d.close();
 }catch(error){d.querySelector('.error').textContent=errorText(error);}finally{button.disabled=false;}};
}
function mergeSelectedLayers(ids){
 const scope=analysisScope(),sources=ids.map(id=>layers.find(l=>l.id===id));
 const valid=()=>scope===analysisScope()&&canCreate()&&sources.every(l=>layers.includes(l)&&canEditLayer(l)&&!l.saving)&&mergeableType(sources);
 if(!valid())throw Error('Select editable layers of the same geometry type.');
 const d=toolDialog('Merge layers','<label>Layer name<input name="name" value="Merged layer" maxlength="160" required></label>');
 const input=d.querySelector('[name=name]'),button=d.querySelector('[type=submit]');button.textContent='Merge';input.focus();input.select();
 d.querySelector('form').onsubmit=async e=>{e.preventDefault();button.disabled=true;try{
  if(!valid())throw Error('Layer selection or access changed. Select the layers again.');
  const name=input.value.trim();if(!name)throw Error('Enter a layer name.');
  for(const layer of sources)if(layer._load)await layer._load();
  if(!valid())throw Error('Layer selection or access changed. Select the layers again.');
  const fc=mergeSelectedFeatures(sources);
  const merged=await addAnalysisResult(fc,name,{color:sources[0].color,opacity:sources[0].opacity,vertical_datum:sources.every(l=>l.vertical_datum===sources[0].vertical_datum)?sources[0].vertical_datum:'Unknown',metadata:{merge:{source_ids:ids,created_at:new Date().toISOString()}}});
  d.close();
  await offerRemoveMergedSources(merged,sources,scope);
 }catch(error){d.querySelector('.error').textContent=errorText(error);}finally{button.disabled=false;}};
}
async function offerRemoveMergedSources(merged,sources,scope){
 if(scope!==analysisScope()||!layers.includes(merged)||!canCreate())return;
 if(!confirm(`Merge complete. Remove the ${sources.length} original layers? The merged layer will be saved first. Saved originals can be restored from Recently deleted for 30 days. Cancel keeps the originals.`))return;
 let removed=0;
 try{
  const check=()=>{if(scope!==analysisScope()||!layers.includes(merged)||!canCreate()||sources.some(l=>!layers.includes(l)||!canEditLayer(l)||l.saving))throw Error('Map or layer access changed.');};
  check();await saveLayer(merged);check();
  if(!merged.saved||merged.saveError)throw Error('The merged layer could not be saved.');
  for(const layer of sources){if(scope!==analysisScope()||!layers.includes(merged)||!canCreate())throw Error('Map access changed.');await trashLayer(layer,{confirmed:true});removed++;}
  toast(`Merged layer saved; ${removed} original layers removed.`);
 }catch(error){toast(`Merged layer kept. ${removed} original layers removed; remaining originals kept. ${errorText(error)}`);}
}
function styleSelectedLayers(ids){
 const scope=analysisScope(),selected=ids.map(id=>layers.find(l=>l.id===id));
 const valid=()=>scope===analysisScope()&&canCreate()&&selected.every(l=>l&&layers.includes(l)&&canEditLayer(l)&&!l.saving&&l.kind==='vector'&&!l.metadata?.annotation);
 if(!valid())throw Error('Select editable vector layers and finish pending saves first.');
 openBulkLayerStyle(selected,async changes=>{
  if(!valid())throw Error('Layer selection or access changed.');
  for(const layer of selected){
   if(!valid())throw Error('Layer selection or access changed.');
   if(Object.keys(changes).some(key=>key!=='opacity'))layer.metadata={...layer.metadata,style:{...layer.metadata?.style,useKMLStyle:false,rules:{mode:'single'}}};
   for(const [key,value] of Object.entries(changes)){
    const card=[...document.querySelectorAll('.layer-card')].find(c=>c.dataset.id===layer.id);
    if(!card)throw Error('Layer is no longer open.');
    await changeLayerStyle({target:{closest:()=>card,dataset:{action:key},value}});
    if(saves.state().failed)throw Error('Style changed here, but saving failed. Use Retry before continuing.');
   }
  }
  renderLayers();toast(`Style applied to ${selected.length} layers.`);
 });
}
function groupSelectedLayers(ids){
 if(!canCreate()||ids.some(id=>{const l=layers.find(item=>item.id===id);return !l||l.saving||!canEditLayer(l);}))throw Error('Select editable layers and finish pending saves first.');
 const group=groupLayers(layerTree,ids,'group-'+crypto.randomUUID());if(!group)return;
 arrangementChanged();renameLayerGroup(group);
}
let editingGroup=null;
function groupDialog(group=null){if(busy||layers.some(l=>l.saving))return toast('Wait for the import or save to finish.');editingGroup=group;$('#group-name').value=group?.name||'';$('#group-title').textContent=group?'Rename group':'New group';$('#group-dialog').showModal();$('#group-name').focus();$('#group-name').select();}
$('#new-group').onclick=()=>groupDialog();
$('#group-form').onsubmit=e=>{e.preventDefault();const name=$('#group-name').value.trim();if(!name)return;if(editingGroup)editingGroup.name=name;else layerTree.unshift({id:'group-'+crypto.randomUUID(),name,children:[],visible:true,collapsed:false});$('#group-dialog').close();arrangementChanged();};
$('#layers').addEventListener('click',e=>{
 if(busy||layers.some(l=>l.saving))return;
 const move=e.target.closest('[data-move]');
 if(move){const id=move.dataset.move,list=parentGroup(layerTree,id)?.children||layerTree,index=list.findIndex(n=>nodeId(n)===id),other=list[index+Number(move.dataset.direction)];if(other){moveNode(layerTree,id,nodeId(other),Number(move.dataset.direction)<0?'before':'after');arrangementChanged();}return;}
 const button=e.target.closest('[data-group-action]');if(!button)return;
 const group=findNode(layerTree,button.closest('[data-group]').dataset.group);if(!group)return;
 const action=button.dataset.groupAction;
 if(action==='rename')return renameLayerGroup(group);
 if(action==='move')return moveGroupDialog(group);
 if(action==='collapse')group.collapsed=!group.collapsed;
 if(action==='visibility')group.visible=group.visible===false;
 if(action==='remove'){if(isReadOnly()||syncing)return;ungroupNode(layerTree,group.id);}
 arrangementChanged();
});
$('#layers').addEventListener('change',e=>{if(e.target.dataset.membership){if(busy||layers.some(l=>l.saving)){renderLayers();return;}moveNode(layerTree,e.target.dataset.membership,e.target.value,e.target.value?'inside':'after');arrangementChanged();}});
installLayerReorder($('#layers'),{
 getTree:()=>layerTree,canMove:()=>!busy&&!layers.some(l=>l.saving),onChange:arrangementChanged
});
const styleNumbers=new Set(['pointSize','lineWidth','fillOpacity','labelSize','labelHaloWidth','labelMinZoom']);
const styleKeys=new Set(['symbol','pointSize','lineStyle','lineWidth','fillColor','fillOpacity','labelField','labelFields','labelSize','labelColor','labelWeight','labelHaloColor','labelHaloWidth','labelPlacement','labelMinZoom','labelAvoidOverlap','rules','view','popup','numberFormats','useKMLStyle']);
const styleSaves=new Map();
installLabelFieldControls($('#layers'),card=>{const layer=layers.find(l=>l.id===card.dataset.id);return layer&&!busy&&!layer.saving&&canEditLayer(layer);});

$('#layers').addEventListener('click',e=>{
 const button=e.target.closest('[data-action="attribute-style"]');if(!button||busy)return;
 const card=button.closest('[data-id]'),layer=layers.find(l=>l.id===card?.dataset.id);if(!layer||layer.saving||!canEditLayer(layer))return;
 openAttributeStyle(layer,async rules=>{if(!layers.includes(layer))throw new Error('This layer is no longer open.');await changeLayerStyle({target:{closest:()=>card,dataset:{action:'rules'},value:rules}});renderLayers();},{onPreview:rules=>{const original=rendered.get(layer.id),shown=makeLayer({...layer,metadata:{...layer.metadata,style:{...layer.metadata?.style,rules}}});if(original)map.removeLayer(original);if(isVisible(layer))shown.addTo(map);return ()=>{map.removeLayer(shown);if(layers.includes(layer)&&rendered.get(layer.id)===original&&isVisible(layer))original?.addTo(map);};}});
});
async function changeLayerStyle(e){
 const card=e.target.closest('[data-id]');if(!card)return;
 const l=layers.find(l=>l.id===card.dataset.id),action=e.target.dataset.action;if(!l||(!canEditLayer(l)&&action!=='visibility'))return;
 if(action==='visibility')l.visible=e.target.checked;
 else if(action==='color'||action==='opacity')l[action]=action==='opacity'?Number(e.target.value):e.target.value;
 else if(action==='labelFields'){const fields=readLabelFields(card);l.metadata={...l.metadata,style:{...l.metadata?.style,labelFields:fields,labelField:fields[0]||''}};}
 else if(styleKeys.has(action)){l.metadata={...l.metadata,style:{...l.metadata?.style,[action]:['useKMLStyle','labelAvoidOverlap'].includes(action)?e.target.checked:styleNumbers.has(action)?Number(e.target.value):e.target.value}};}
 else return;
 if(e.target.type==='range'){const output=e.target.parentElement.querySelector('output');if(output)output.textContent=Math.round(Number(e.target.value)*100)+'%';}
 map.removeLayer(rendered.get(l.id));const next=makeLayer(l);rendered.set(l.id,next);if(isVisible(l))next.addTo(map);syncStack();layerControl?.refresh();
 if(l.saved&&canEditLayer(l)){
  const payload={visible:l.visible!==false,color:l.color,opacity:l.opacity??.8,metadata:l.metadata||{}};
  const save=saves.run(`style:${l.id}`,async()=>{
   const query=db.from('layers').update(payload).eq('id',l.id);
   if(!LOCAL_TESTING&&payload.metadata.spreadsheet_table){
    const {error}=await query.eq('metadata->spreadsheet_table->>revision',payload.metadata.spreadsheet_table.revision).select('id').single();
    if(error)throw Error('Refresh this table before saving its settings.');
   }else{const {error}=await query;if(error)throw error;}
  }).catch(error=>toast('Style changed here, but could not save: '+error.message));
  styleSaves.set(l.id,save);await save;if(styleSaves.get(l.id)===save)styleSaves.delete(l.id);
 }
}
$('#layers').addEventListener('input',e=>{if(e.target.type==='number'){if(e.target.value!==''&&e.target.validity.valid)changeLayerStyle(e).catch(error=>toast(errorText(error)));return;}if(e.target.type==='range'||e.target.type==='color'){
 const card=e.target.closest('[data-id]'),l=layers.find(l=>l.id===card?.dataset.id);if(!l)return;
 const action=e.target.dataset.action;if(!canEditLayer(l))return;
 if(action==='color'||action==='opacity')l[action]=action==='opacity'?Number(e.target.value):e.target.value;
 else if(action==='fillColor'||action==='fillOpacity')l.metadata={...l.metadata,style:{...l.metadata?.style,[action]:action==='fillOpacity'?Number(e.target.value):e.target.value}};
 const output=e.target.parentElement.querySelector('output');if(output)output.textContent=Math.round(Number(e.target.value)*100)+'%';
 map.removeLayer(rendered.get(l.id));const next=makeLayer(l);rendered.set(l.id,next);if(isVisible(l))next.addTo(map);syncStack();layerControl?.refresh();
}});
$('#layers').addEventListener('change',e=>changeLayerStyle(e).catch(error=>toast(errorText(error))));
function canImportDirectly(item){
 if(!activeMap||!user||item.editLayer||item.replaceTarget||item.image||!($('#custom-crs').value.trim()||selectedCRS))return false;
 if(item.rows){
  const find=re=>item.fields.filter(f=>re.test(f.trim()));
  return find(/^(lon|lng|longitude|easting|x)$/i).length===1&&find(/^(lat|latitude|northing|y)$/i).length===1;
 }
 return item.kind!=='raster'||item.hasTransform===true;
}
function showCSVResult(item,layer){
 const r=layer.metadata.import_report;if(!r)return;
 importJob(layer.name,`${r.imported} points imported · ${r.cleaned} rows cleaned · ${r.skipped.length} rows skipped`,false);
 if(!r.skipped.length)return;
 const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='View skipped rows';details.append(summary);
 const list=document.createElement('ul');for(const issue of r.skipped){const li=document.createElement('li');li.textContent=`${item.rowNumbers?'Line':'Row'} ${issue.row}: ${issue.reason}`;list.append(li);}details.append(list);
 const download=document.createElement('button');download.type='button';download.className='secondary';download.textContent='Download skipped rows';download.onclick=()=>{
  const rows=r.skipped.map(issue=>({...issue,values:item.rows[issue.index]}));const url=URL.createObjectURL(new Blob([JSON.stringify({file:item.files[0]?.name,rows},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=item.name+'-skipped-rows.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };details.append(download);$('#import-job').append(details);
}
function renderQueue(){$('#queue').innerHTML=queue.length?`<div class="list-heading">IMPORT QUEUE <span>${queue.length}</span></div>`+queue.map((q,i)=>`<div class="queue-item"><div><strong>${esc(q.name)}</strong><small>${esc(q.format)} · ${q.source?'CRS detected':'Choose coordinate system'}</small></div><button class="review-button" data-index="${i}">Review →</button><button class="small-button" data-discard="${i}" aria-label="Discard ${esc(q.name)} from import queue">×</button></div>`).join(''):'';}
async function handleFiles(files,dropLocation=null){
 files=Array.from(files||[]);if(!files.length)return;
 if(isPermissionReadOnly())return toast('Editing access is required to import files.');
 if(busy||syncing)return toast('Wait for the current import or save to finish, then drop the files again.');
 if(activeMap&&!mapEditing){mapEditing=true;updateAccess();refreshEditMode();renderLayers();}
 try{await routeMapFiles(files,{getScope:analysisScope,importPhotos:files=>photoLocations?.importFiles(files),importLayers:handleGISFiles},dropLocation);}
 catch(error){toast('Import failed: '+errorText(error));}
 finally{$('#files').value='';}
}
async function importWorkbook(file){
 if(!spreadsheetFile(file))return false;
 const scope=analysisScope(),valid=()=>scope===analysisScope()&&!isReadOnly()&&!!(LOCAL_TESTING||user);
 $('#import-job').hidden=true;
 await openWorkbook(file,{project:activeMap,layers,catalogue:crsList,valid,convert,
  link:(layer,options,data)=>spreadsheetSync.connect(layer,options,data),
  linked:layer=>spreadsheetSync.linked(layer),
  async update(layer,fc,progress){
   if(!valid()||!canEditLayer(layer)||!layers.includes(layer)||syncing||draftSaving||layer.saving||geometryEditor?.active||fieldTools?.pending)
    throw Error('Finish the current edit or save, then try the join again.');
   progress('Updating '+layer.name+'…');
   layer.saving=true;
   try{await replaceLayer(layer,{...layer,fc},true,true);}
   finally{layer.saving=false;}
   if(valid()){explorer?.refresh();refreshLabels();refreshSaveStatus();}
  },
  async add(layer,group,progress){
   layer.color=colours[layers.length%colours.length];addLayer(layer);
   if(group){
    layerTree=layerTree.filter(node=>node!==layer.id);
    if(!layerTree.includes(group))layerTree.unshift(group);
    group.children.push(layer.id);renderLayers();
   }
   if(user&&activeMap)await saveLayer(layer,progress);
  },
  finish(imported,warnings,updated){
   if(imported.some(l=>!l.metadata.spreadsheet_table))fit();
   else if(imported.length)explorer?.openTable(imported[0].id);
   else if(updated.length)explorer?.openTable(updated[0].layer.id,[...updated[0].tables][0]);
   const summary=[...updated.map(({layer,changed})=>layer.name+(changed?' updated':' already up to date')),imported.length?imported.length+' imported from '+file.name:''].filter(Boolean).join(' · ');
   if(warnings.length)importJob(summary,warnings.join(' · '),false);
   toast(warnings.length?warnings.join(' · '):summary+(activeMap?'':' · Save the map to keep these layers.'));
  }
 });
 return true;
}
async function handleGISFiles(files,dropLocation=null){if(isReadOnly()||busy||!files.length)return;if(!LOCAL_TESTING&&[...files].some(f=>f.size>CLOUD_FILE_LIMIT))return toast('Cloud storage currently accepts files up to 50 MB each. Use an XYZ tile link for larger imagery.');setBusy(true,'Loading GIS engine…');importJob('Reading files','Loading GIS engine…');toast('Loading files and inspecting their coordinate systems…');try{const scope=analysisScope();const result=await inspect(files,m=>{$('#cloud-state').textContent=m;importJob('Reading files',m);},{workbook:importWorkbook,resolveReferences:createReferenceResolver({library:workspaceLibrary,files,valid:()=>{if(scope!==analysisScope()||isReadOnly()||(!LOCAL_TESTING&&!user))throw Error('The project or workspace changed. Start the import again.');}})});for(const item of result.items)if(item.image&&dropLocation)item.image.placement={lng:dropLocation.lng,lat:dropLocation.lat,width:100,rotation:0};queue.push(...result.items);renderQueue();if(result.errors.length){$('#review-error').textContent='';toast(result.errors.join('\n'));$('#queue').insertAdjacentHTML('beforeend',`<div class="error import-errors">${result.errors.map(esc).join('<br>')}</div>`);}if(result.items.length){setBusy(false);for(const item of result.items){const index=queue.indexOf(item);if(index<0)continue;openReview(index,false);if(canImportDirectly(item))await reviewAction(false,true);}const remaining=result.items.find(item=>queue.includes(item));if(remaining){openReview(queue.indexOf(remaining));if(remaining.importError)$('#review-error').textContent=remaining.importError;}}}catch(e){toast(errorText(e))}finally{setBusy(false);$('#files').value='';if($('#import-job progress'))$('#import-job').hidden=true;}}
document.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||e.repeat||e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]'))return;if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='u'&&!e.altKey){e.preventDefault();if(!busy&&!isReadOnly()&&!document.querySelector('dialog[open]'))$('#files').click();}});
$('#files').onchange=e=>handleFiles(e.target.files);for(const selector of ['#dropzone','#add-files'])$(selector).onclick=()=>{if(!busy)$('#files').click();};$('#dropzone').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('#files').click();}};
installFileDropOverlay();document.addEventListener('dragover',e=>e.preventDefault());document.addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer?.files?.length)handleFiles(rememberDrop(e.dataTransfer),e.target.closest('#map')?map.mouseEventToLatLng(e):null)});
$('#queue').onclick=e=>{if(busy)return;const discard=e.target.closest('[data-discard]');if(discard){queue.splice(Number(discard.dataset.discard),1);if(preview){map.removeLayer(preview);preview=null;}renderQueue();updateEmpty();return;}const b=e.target.closest('[data-index]');if(b)openReview(Number(b.dataset.index));};
let selectedCRS='',selectedLabel='';
function selectCRS(code,label){selectedCRS=code;selectedLabel=label;$('#crs-search').value=label;$('#crs-selected').textContent=code?`✓ ${label}`:'Choose an EPSG system or enter a custom definition below.';$('#crs-results').hidden=true;$('#crs-search').setAttribute('aria-expanded','false');}
function openReview(i,show=true){if(busy)return;reviewIndex=i;const q=queue[i];$('#review-form').reset();$('#review-title').textContent=q.name;$('#layer-name').value=q.name;$('#review-summary').textContent=`${q.format} · ${q.kind==='raster'?`${q.info.size?.join(' × ')} pixels`:`${q.count.toLocaleString()} features`}`;$('#review-error').textContent='';$('#csv-fields').hidden=!q.rows;
 if(q.excludedPaperSpace)$('#review-summary').textContent+=` · ${q.excludedPaperSpace.toLocaleString()} page-layout objects excluded`;
 $('#cad-review').hidden=q.format!=='DWG';const references=q.cad?.references||[],cadNotices=[...(q.cad?.warnings||[]),...references.filter(r=>r.issue).map(r=>`${r.name}: ${r.issue}`)];$('#cad-diagnostics').hidden=!cadNotices.length;$('#cad-warnings').textContent=cadNotices.join('\n');if(references.length)$('#review-summary').textContent+=` · ${references.filter(r=>r.included).length} linked drawings included · ${references.filter(r=>!r.included).length} skipped`;
 $('#image-fields').hidden=!q.image;
 for(const selector of ['#crs-search','#vertical'])$(selector).closest('label').hidden=!!q.image;
 $('#crs-selected').hidden=!!q.image;$('#review-form>details').hidden=!!q.image;

 if(q.image){const center=map.getCenter(),placement=q.review?.image||q.image.placement||{lng:center.lng,lat:center.lat,width:100,rotation:0};for(const key of ['lng','lat','width','rotation'])$('#image-'+key).value=placement[key];$('#image-gps').hidden=!q.image.gps;$('#image-gps').onclick=()=>{$('#image-lng').value=q.image.gps.longitude;$('#image-lat').value=q.image.gps.latitude;};}
 let label='';if(q.source){const codes=[...q.source.matchAll(/(?:ID|AUTHORITY)\["EPSG",\s*"?(\d+)/g)];const code=codes.at(-1)?.[1];label=code?`EPSG:${code} — ${crsList.find(c=>c.code==='EPSG:'+code)?.name||'Embedded definition'}`:q.source.match(/^[^\[]+\["([^"]+)/)?.[1]||'Embedded coordinate system';}
 const initial=importCRS(q.image?null:activeMap,q.source,label);selectCRS(initial.code,initial.label);
 $('#import-crs-note').textContent=initial.fromProject?`No file CRS was found. Using the map CRS: ${initial.label}. You can change it for this import.`:q.source?'Using the file’s coordinate system. You can change it for this import.':'';
 $('#use-embedded').hidden=!q.source||!initial.fromProject;$('#use-embedded').onclick=()=>{selectCRS(q.source,label);$('#custom-crs').value='';$('#import-crs-note').textContent='Using the file’s embedded CRS for this import.';};
 if(q.rows){
 $('#table-mode').value=q.review?.tableMode||'coordinates';
 $('#join-layer').innerHTML=layers.filter(l=>l.kind==='vector'&&l.fc&&!l.metadata?.annotation&&!l.metadata?.spreadsheet_table).map(l=>`<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');
 if(q.review?.joinLayer)$('#join-layer').value=q.review.joinLayer;
 $('#join-row-key').innerHTML=q.fields.map(f=>`<option>${esc(f)}</option>`).join('');
 const joinColumns=()=>{const target=layers.find(l=>l.id===$('#join-layer').value);$('#join-feature-key').innerHTML=[...new Set((target?.fc?.features||[]).flatMap(f=>Object.keys(f.properties||{})))].map(f=>`<option>${esc(f)}</option>`).join('');};
 $('#join-layer').onchange=joinColumns;joinColumns();
 if(q.review?.joinRowKey)$('#join-row-key').value=q.review.joinRowKey;if(q.review?.joinFeatureKey)$('#join-feature-key').value=q.review.joinFeatureKey;
 const tableMode=()=>{const join=$('#table-mode').value==='join';$('#join-fields').hidden=!join;for(const selector of ['#csv-x','#csv-y'])$(selector).closest('label').hidden=join;if(join)selectCRS('EPSG:4326','EPSG:4326 — Existing layer coordinates');};$('#table-mode').onchange=tableMode;tableMode();
 }
 if(q.rows){for(const s of ['#csv-x','#csv-y'])$(s).innerHTML=q.fields.map(f=>`<option>${esc(f)}</option>`).join('');$('#csv-x').value=q.fields.find(f=>/^(lon|lng|longitude|easting|x)$/i.test(f))||q.fields[0];$('#csv-y').value=q.fields.find(f=>/^(lat|latitude|northing|y)$/i.test(f))||q.fields[1]||q.fields[0];}
 if(q.review){const r=q.review;selectCRS(r.selectedCRS,r.selectedLabel);$('#layer-name').value=r.name;$('#custom-crs').value=r.custom||'';$('#vertical').value=r.vertical;if(r.x)$('#csv-x').value=r.x;if(r.y)$('#csv-y').value=r.y;$('#epoch').value=r.epoch||'';$('#pipeline').value=r.pipeline||'';$('#gcps').value=r.gcps||'';}
 if(q.kml)$('#import-crs-note').textContent+=' All '+q.count+' placemarks will be imported together. Folder paths, names, colours and source heights are retained. '+q.kml.projected+' 3D objects need a plan-view representation. '+Object.entries(q.kml.omitted).filter(([,n])=>n).map(([type,n])=>n+' '+type).join(', ')+(Object.values(q.kml.omitted).some(Boolean)?' cannot be displayed on this 2D map.':'');
 if(q.format==='DWG'&&!q.editLayer)$('#import-crs-note').textContent+=' Original CAD layers will be preserved as separate editable layers, grouped under the drawing.';
 else if(q.format==='DXF'&&!q.editLayer)$('#import-crs-note').textContent+=' Points, lines and shapes will be imported as separate editable layers.';
 if(q.replaceTarget){$('#import-crs-note').textContent='Replace data: review coordinates, then check changed columns. Presentation is retained.';}if(q.editLayer){$('#import-crs-note').textContent='Editing this layer’s source settings. Save to rebuild it from the original file.';$('#use-embedded').hidden=true;}$('#import-layer').textContent=q.replaceTarget?'Review replacement →':q.editLayer?'Save layer settings':'Import layer →';if(show)$('#review').showModal();}
$('#crs-search').oninput=()=>{selectedCRS='';selectedLabel='';$('#crs-selected').textContent='Select a result to confirm the coordinate system.';const term=$('#crs-search').value.toLowerCase().trim();const terms=term.replace('epsg:','').split(/\s+/);let matches=crsList.filter(c=>terms.every(t=>(c.code+' '+c.name).toLowerCase().includes(t)));matches.sort((a,b)=>Number(b.code.toLowerCase()==='epsg:'+term)-Number(a.code.toLowerCase()==='epsg:'+term));matches=matches.slice(0,40);$('#crs-results').innerHTML=matches.map(c=>`<button type="button" role="option" data-code="${c.code}"><b>${c.code}</b><span>${esc(c.name)}</span></button>`).join('')||'<p>No matching EPSG reference. You can enter WKT or PROJ under advanced settings.</p>';$('#crs-results').hidden=false;$('#crs-search').setAttribute('aria-expanded','true');};
$('#crs-results').onclick=e=>{const b=e.target.closest('[data-code]');if(b){const c=crsList.find(c=>c.code===b.dataset.code);selectCRS(c.code,`${c.code} — ${c.name}`);}};
function settings(){if(queue[reviewIndex].rows&&$('#table-mode').value!=='join'&&$('#csv-x').value===$('#csv-y').value)throw Error('Choose different columns for X and Y.');return {skipInvalid:$('#csv-skip-invalid').checked,tableMode:$('#table-mode').value,joinLayer:$('#join-layer').value,joinFeatureKey:$('#join-feature-key').value,joinRowKey:$('#join-row-key').value,crs:queue[reviewIndex].rows&&$('#table-mode').value==='join'?'EPSG:4326':$('#custom-crs').value.trim()||selectedCRS,x:$('#csv-x').value,y:$('#csv-y').value,epoch:$('#epoch').value,pipeline:$('#pipeline').value.trim(),gcps:$('#gcps').value.trim(),...(queue[reviewIndex].image?{image:Object.fromEntries(['lng','lat','width','rotation'].map(key=>[key,Number($('#image-'+key).value)]))}:{})};}
async function convertCurrent(progress){const q=queue[reviewIndex];const s=settings();q.review={selectedCRS,selectedLabel,name:$('#layer-name').value,custom:$('#custom-crs').value,vertical:$('#vertical').value,...s};const name=$('#layer-name').value||q.name,crsLabel=$('#custom-crs').value?'Custom definition':selectedLabel,vertical_datum=$('#vertical').value;let conversionItem=q;
 if(q.rows&&s.tableMode==='join'){const target=layers.find(l=>l.id===s.joinLayer);if(!target?.fc)throw Error('Import a spatial layer first, then choose it for the table join.');const {fc}=joinRows(target.fc,q.rows,s.joinFeatureKey,s.joinRowKey);conversionItem={...q,rows:null,fc};}
 const report=q.rows&&s.tableMode!=='join'?analyzeCSVRows(q.rows,s.x,s.y,{rowNumbers:q.rowNumbers,rowIssues:q.rowIssues,geographic:/^EPSG:4326$/i.test(s.crs)}):null;
 const data=await cachedConversion(conversionItem,s,convert,progress);return {id:crypto.randomUUID(),name,kind:q.kind,color:colours[layers.length%colours.length],opacity:.85,visible:true,source_crs:s.crs,crsLabel,vertical_datum,metadata:{...(report?{import_report:{total:report.total,imported:report.fc.features.length,cleaned:new Set([...report.repairs.map(r=>r.row),...(q.tableRepairs||[]).map(r=>r.line)]).size,encoding:q.encoding,skipped:report.issues.map(({values,...issue})=>issue)}}:{}),format:q.format,...(q.kml?{kml_import:q.kml,style:{useKMLStyle:true,labelField:'Name'}}:{}),...(['DXF','DWG'].includes(q.format)?{cad_import:{...q.cad,modelSpaceOnly:true,excludedPaperSpace:q.excludedPaperSpace||0}}:{}),...(q.cad?{style:{labelField:'Text',rules:{mode:'expression',expressions:{color:'[CAD colour]'}}}}:{}),local_only:q.localOnly||false,...(q.image?{image_annotation:true}:{}),import_settings:{...q.review},source_layer:q.layerName,source_names:q.files.map(f=>f.name),source_epoch:s.epoch||null,pipeline:s.pipeline||null,control_points:s.gcps||null,height_transformation:'none',engine:'GDAL 3.8 / PROJ 9.3 browser',display_only:true},files:q.files,...data,url:data.blob?URL.createObjectURL(data.blob):null,saved:false};}
async function editStyleLibrary(layer){
 const scope=analysisScope();await openStyleLibrary(layer,{db,workspace:currentWorkspace?.id||'local',getLayers:()=>layers,canEdit:l=>scope===analysisScope()&&layers.includes(l)&&canEditLayer(l),apply:async(chosen,snapshot)=>{
  if(busy||syncing||geometryEditor?.pending)throw Error('Finish current work first');setBusy(true,'Applying styles…');try{
   for(const l of chosen){if(!l.saved)await saveLayer(l);await styleSaves.get(l.id);}
   const {error}=await db.rpc('apply_map_style',{p_ids:chosen.map(l=>l.id),p_style:snapshot});if(error)throw error;
   for(const l of chosen){l.color=snapshot.color;l.opacity=snapshot.opacity;l.metadata={...l.metadata,style:{...snapshot.style,view:l.metadata?.style?.view,popup:l.metadata?.style?.popup}};redrawLayer(l);}
   markSyncDirty();renderLayers();updateEmpty();toast('Styles saved. Sync when ready.');
  }finally{setBusy(false);}
 }});
}
async function chooseReplacement(layer){
 if(!canEditLayer(layer)||busy||layer.saving||!layer.saved)return toast('Save the layer and finish current edits first.');
 const input=document.createElement('input');input.type='file';input.multiple=true;
 input.onchange=async()=>{if(!input.files.length)return;setBusy(true,'Reading replacement…');try{
  const scope=analysisScope();const result=await inspect(input.files,()=>{},{resolveReferences:createReferenceResolver({library:workspaceLibrary,files:input.files,valid:()=>{if(scope!==analysisScope()||isReadOnly()||(!LOCAL_TESTING&&!user))throw Error('Map access changed.');}})});if(result.errors.length)throw Error(result.errors.join('\n'));if(result.items.length!==1||result.items[0].kind!=='vector')throw Error('Choose one vector dataset (include all Shapefile parts). For a multi-sheet file, export the required sheet first.');
  if(!layers.includes(layer)||!canEditLayer(layer))throw Error('Map changed');const item=result.items[0];item.replaceTarget=layer;item.expectedFC=layer.fc;item.review=reuseImportSettings(layer,item);queue.push(item);renderQueue();setBusy(false);openReview(queue.length-1);
 }catch(e){toast(errorText(e));}finally{setBusy(false);}};input.click();
}
async function saveReplacement(old,next,restore=null){
 if(!layers.includes(old)||!canEditLayer(old))throw Error('Layer is no longer editable');
 await styleSaves.get(old.id);const uploaded=[];let payload;
 try{
  if(!restore){for(const file of next.files||[]){if(!LOCAL_TESTING&&(isArchiveFile(file)||file.localOnlyArchive))continue;if(!LOCAL_TESTING)await assertCloudFile(file);const path=`${user.id}/${crypto.randomUUID()}/${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;if(!LOCAL_TESTING)await registerUpload(db,activeMap.id,path);const {error}=await db.storage.from('gis-files').upload(path,file);if(error)throw error;uploaded.push(path);}
   payload={name:old.name,source_crs:next.source_crs,vertical_datum:next.vertical_datum,bounds:next.bounds,original_paths:attachmentPaths(next.fc,uploaded),metadata:{...old.metadata,...next.metadata,style:old.metadata?.style,source_paths:uploaded,crs_label:next.crsLabel}};
  }
  const {data,error}=await db.rpc('replace_vector_versioned',{p_layer_id:old.id,p_layer:payload||{},p_features:next?.fc?.features||[],p_expected:old.metadata?.data_revision||'',p_restore:restore});if(error)throw error;
  if(!layers.includes(old))return;Object.assign(old,data.layer,{fc:{type:'FeatureCollection',features:data.features},feature_count:data.features.length,files:restore?[]:next.files});old.metadata.data_revision=data.data_revision;old.crsLabel=old.metadata.crs_label;markSyncDirty();redrawLayer(old);renderLayers();updateEmpty();
 }catch(error){if(uploaded.length)await db.storage.from('gis-files').remove(uploaded);throw error;}
}
async function restoreLayerData(layer,version){if(busy||syncing)throw Error('Finish current work first');setBusy(true,'Restoring data…');try{await saveReplacement(layer,null,version);toast('Previous data restored. Sync when ready.');}finally{setBusy(false);}}
async function openLayerSettings(layer){
 if(busy||layer.saving)return toast('Wait for the current import or save to finish.');
 if(layer.metadata?.xyz)return openXYZ(layer);
 const existing=queue.findIndex(q=>q.editLayer===layer);if(existing>=0)return openReview(existing);
 setBusy(true,'Opening original layer settings…');
 try{
  let files=layer.files;
  if(!files?.length){files=[];for(const [i,path] of (layer.metadata?.source_paths||layer.original_paths||[]).filter(p=>p!==layer.raster_path&&!p.endsWith('/display.png')&&!p.includes('/attachments/')).entries()){
   const {data,error}=await db.storage.from('gis-files').download(path);if(error)throw error;
   files.push(new File([data],layer.metadata?.source_names?.[i]||path.split('/').at(-1)));
  }}
  if(!files.length)throw Error('The original file is unavailable. Import the source file again to change its coordinate settings.');
  const result=await inspect(files,message=>$('#cloud-state').textContent=message,{cadImport:layer.metadata?.cad_import});
  const candidates=result.items.filter(q=>q.kind===layer.kind);
  const q=candidates.find(q=>q.layerName&&q.layerName===layer.metadata?.source_layer)|| (candidates.length===1?candidates[0]:candidates.find(q=>q.name===layer.name));
  if(!q)throw Error(result.errors.join('\n')||'Could not identify the original dataset. Import the source file again.');
  const m=layer.metadata||{};
  q.editLayer=layer;q.review={selectedCRS:layer.source_crs,selectedLabel:layer.crsLabel||layer.source_crs,custom:'',epoch:m.source_epoch||'',pipeline:m.pipeline||'',gcps:m.control_points||'',x:q.fields?.find(f=>/^(lon|lng|longitude|easting|x)$/i.test(f))||q.fields?.[0],y:q.fields?.find(f=>/^(lat|latitude|northing|y)$/i.test(f))||q.fields?.[1],...m.import_settings,name:layer.name,vertical:layer.vertical_datum||'Unknown'};
  queue.push(q);renderQueue();setBusy(false);openReview(queue.length-1);
 }catch(e){toast(errorText(e));}finally{setBusy(false);}
}
async function replaceLayer(old,next,replaceStyle=false,background=false){
 const metadata={...old.metadata,...next.metadata,style:replaceStyle?next.metadata?.style:old.metadata?.style,crs_label:next.crsLabel};
 const payload={name:next.name,source_crs:next.source_crs,vertical_datum:next.vertical_datum,metadata,bounds:next.bounds,original_paths:attachmentPaths(next.fc,next.original_paths||old.original_paths||[])};
 if(old.metadata?.spreadsheet_table){
  if(next.fc.features.some(f=>f.geometry))throw Error('Import coordinate columns as points to add locations.');
  metadata.spreadsheet_table=encodeTable(next.fc);
  if(old.saved){
   await styleSaves.get(old.id);
   const query=db.from('layers').update({metadata,feature_count:next.fc.features.length}).eq('id',old.id);
   if(!LOCAL_TESTING)query.eq('metadata->spreadsheet_table->>revision',old.metadata.spreadsheet_table.revision);
   const {error}=await query.select('id').single();
   if(error)throw Error('Table save failed. Refresh the map to check for other edits. '+errorText(error));
  }
  if(layers.includes(old)){
   old.metadata=metadata;old.fc=next.fc;old.feature_count=next.fc.features.length;
   markSyncDirty();renderLayers();updateEmpty();explorer?.refresh();
  }
  return;
 }
 let rasterPath;
 if(old.saved&&!(!LOCAL_TESTING&&isLocalGeoTIFF(old))){
  await styleSaves.get(old.id);
  if(next.kind==='vector'&&LOCAL_TESTING){payload.fc=next.fc;payload.feature_count=next.fc.features.length;}
  else if(next.kind==='raster'){rasterPath=`${user.id}/${crypto.randomUUID()}/display.png`;if(!LOCAL_TESTING)await registerUpload(db,activeMap.id,rasterPath);const {error}=await db.storage.from('gis-files').upload(rasterPath,next.blob);if(error)throw error;payload.raster_path=rasterPath;}
  if(next.kind==='vector'&&!LOCAL_TESTING){
   const merged=background?await mergeVectorEdits(db,old,next,payload):await mergeVectorWithReview(db,old,next,payload,resolveEditConflicts);
   Object.assign(payload,merged.layer);next={...next,fc:merged.fc};
  }else{
   const {error}=await db.from('layers').update(payload).eq('id',old.id).select('id').single();
   if(error){if(rasterPath)await db.storage.from('gis-files').remove([rasterPath]);throw error;}
  }
 }
 if(!layers.includes(old))return;
 const oldURL=old.url,oldRaster=old.raster_path;
 markSyncDirty();map.removeLayer(rendered.get(old.id));Object.assign(old,payload,{fc:next.fc,blob:next.blob,url:next.url,files:next.files,...(next.kind==='vector'?{feature_count:next.fc.features.length}:{})});
 const ml=makeLayer(old);rendered.set(old.id,ml);if(isVisible(old))ml.addTo(map);renderLayers();updateEmpty();
 if(oldURL?.startsWith('blob:'))URL.revokeObjectURL(oldURL);
 if(rasterPath&&oldRaster)await db.storage.from('gis-files').remove([oldRaster]);
}
function importJob(name,message,running=true){
 const el=$('#import-job');el.hidden=false;
 el.innerHTML=`<strong>${esc(name)}</strong><p>${esc(message)}</p>${running?'<progress aria-label="Import in progress"></progress><small>Keep this tab open. You can pan, zoom and style existing layers while this runs.</small>':'<button type="button" class="secondary" id="dismiss-job">Dismiss</button>'}`;
 if(!running)$('#dismiss-job').onclick=()=>el.hidden=true;
}
async function reviewAction(isPreview,direct=false){
 if(busy)return;
 const background=direct||queue[reviewIndex].kind==='raster',q=queue[reviewIndex];
 try{if(!settings().crs.trim())throw Error('Choose the source coordinate system before importing.');}catch(e){$('#review-error').textContent=errorText(e);return;}
 setBusy(true,'Transforming coordinates…');$('#review-error').textContent='';$('#import-layer').disabled=$('#preview-layer').disabled=true;
 const progress=message=>{if(background)importJob(q.review?.name||q.name,message);$('#cloud-state').textContent=message;};
 try{
  const pending=convertCurrent(progress);
  if(background){$('#review').close();progress(q.kind==='raster'?'Preparing raster in the background…':'Importing points…');}
  let l=await pending;
  const sourceMetadata=(q.editLayer||q.replaceTarget)?.metadata;
  if(sourceMetadata?.cad_layer!==undefined)l=splitDXFSections(l,{cadLayer:sourceMetadata.cad_layer})[0];
  else if(sourceMetadata?.dxf_geometry)l=splitDXFSections(l,{only:sourceMetadata.dxf_geometry})[0];
  if(preview){map.removeLayer(preview);preview=null;}
  if(isPreview){
   preview=makeLayer(l).addTo(map);if(!background)map.fitBounds(preview.getBounds(),{padding:[45,45],maxZoom:17});
   $('#review').close();toast('Preview ready. Inspect the position, then select Review again to import.');updateEmpty();
   if(background)importJob(l.name,'Preview ready. Use Fit all layers to see it, then Review to import.',false);
  }else{
   if(q.replaceTarget){const old=q.replaceTarget;if(!layers.includes(old)||!canEditLayer(old))throw Error('Original layer is no longer available');if(old.fc!==q.expectedFC)throw Error('Layer changed while reviewing. Start replacement again.');const features=await confirmReplacement(old,l);if(!features)return;l.fc={...l.fc,features};await saveReplacement(old,l);queue.splice(queue.indexOf(q),1);renderQueue();$('#review').close();toast('Data replaced and saved as a draft. Sync when ready.');return;}
   const imported=q.editLayer?[l]:['DXF','DWG'].includes(l.metadata?.format)?splitDXFSections(l):[l];
   if(q.editLayer)await replaceLayer(q.editLayer,l);else{
    imported.forEach(l=>addLayer(l));
    if(q.importGroup&&imported.length===1&&l.metadata?.format!=='DWG'){const ids=imported.map(part=>part.id);layerTree=layerTree.filter(node=>!ids.includes(node));let group=layerTree.find(node=>node.id===q.importGroup.id);if(!group){group={...q.importGroup,visible:true,collapsed:false,children:[]};layerTree.unshift(group);}group.children.push(...ids);renderLayers();}

    if(imported.length>1||l.metadata?.format==='DWG'){const ids=imported.map(part=>part.id);layerTree=layerTree.filter(node=>!ids.includes(node));layerTree.unshift({id:crypto.randomUUID(),name:l.name,visible:true,collapsed:false,children:ids});renderLayers();}
   }
   queue.splice(queue.indexOf(q),1);renderQueue();$('#review').close();if(!background)fit();
   if(user&&!q.editLayer){const failures=[];for(const part of imported){try{await saveLayer(part,progress);}catch(e){failures.push(`${part.name}: ${errorText(e)}`);}}if(failures.length){if(background)importJob(l.name,'Imported, but saving failed: '+failures.join('; ')+' Use Save on the layer to retry.',false);toast('Imported; saving needs attention: '+failures.join('; '));return;}}
   else toast(q.editLayer?'Layer settings saved.':'Layer imported. Sign in and save to access it on your phone.');
   if(background)importJob(l.name,'Import complete. Use the target icon beside the layer to show it on the map.',false);showCSVResult(q,l);if(direct&&l.kind==='vector')fit();
  }
 }catch(e){q.importError=errorText(e);if(background){importJob(q.name,'Import failed: '+errorText(e)+' Select Review to retry.',false);toast('Import needs attention. Your file remains available to retry.');}else $('#review-error').textContent=errorText(e);}
 finally{setBusy(false);$('#import-layer').disabled=$('#preview-layer').disabled=false;}
}
$('#preview-layer').onclick=()=>reviewAction(true);$('#review-form').onsubmit=e=>{e.preventDefault();reviewAction(false);};
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>document.getElementById(b.dataset.close).close();
let editingXYZ=null;
function openXYZ(layer=null){
 if(isReadOnly())return;
 if(busy||layers.some(l=>l.saving)||styleSaves.size)return toast('Wait for the current import or save to finish.');
 editingXYZ=layer;$('#xyz-form').reset();$('#xyz-error').textContent='';
 $('#xyz-title').textContent=layer?'Edit XYZ tiles':'Add XYZ tiles';$('#xyz-submit').textContent=layer?'Save tile settings':'Add tiles';
 if(layer){const x=layer.metadata.xyz;$('#xyz-name').value=layer.name;$('#xyz-url').value=x.url;$('#xyz-attribution').value=x.attribution;$('#xyz-min').value=x.minZoom;$('#xyz-max').value=x.maxZoom;}
 $('#xyz-dialog').showModal();
}
$('#add-xyz').onclick=()=>openXYZ();
$('#xyz-form').onsubmit=async e=>{
 e.preventDefault();const button=$('#xyz-submit');if(button.disabled)return;button.disabled=true;$('#xyz-error').textContent='';
 try{
  const xyz=xyzSettings({url:$('#xyz-url').value,attribution:$('#xyz-attribution').value,minZoom:$('#xyz-min').value,maxZoom:$('#xyz-max').value});
  const name=$('#xyz-name').value.trim();if(!name)throw Error('Enter a layer name.');
  if(editingXYZ){
   const l=editingXYZ,metadata={...l.metadata,xyz};
   if(l.saved){const{error}=await db.from('layers').update({name,metadata}).eq('id',l.id);if(error)throw error;}
   markSyncDirty();Object.assign(l,{name,metadata});refreshSaveStatus();map.removeLayer(rendered.get(l.id));const next=makeLayer(l);rendered.set(l.id,next);if(isVisible(l))next.addTo(map);syncStack();renderLayers();
  }else{
   const center=map.getCenter(),bounds=map.getBounds();
   const l={id:crypto.randomUUID(),name,kind:'raster',source_crs:'EPSG:3857',crsLabel:'XYZ · Web Mercator',vertical_datum:'Not applicable',color:'#147d72',opacity:1,visible:true,saved:false,
    bounds:[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()],metadata:{xyz,xyzView:{center:[center.lat,center.lng],zoom:map.getZoom()}},files:[]};
   addLayer(l);if(map.getZoom()<xyz.minZoom)map.setView([center.lat,center.lng],xyz.minZoom);
   if(user&&activeMap){try{await saveLayer(l);}catch(error){toast('Tiles added; use Save to retry: '+errorText(error));}}
   else toast('Tiles added. Create a map, then Save to keep this link.');
  }
  $('#xyz-dialog').close();
 }catch(error){$('#xyz-error').textContent=errorText(error);}finally{button.disabled=false;}
};
let identifyActive=false;
function identify(value){identifyActive=value;$('#identify').setAttribute('aria-pressed',String(value));$('#feature-info').hidden=!value;$('#map').classList.toggle('identifying',value);if(value){map.closePopup();$('#feature-info-title').textContent='Feature information';$('#feature-info-content').textContent='Click a point, line or shape on the map to inspect its attributes.';}}
$('#identify').onclick=()=>identify(!identifyActive);$('#close-info').onclick=()=>identify(false);
$('#fit').onclick=fit;$('#help').onclick=()=>$('#help-dialog').showModal();
let locationMarker;$('#locate').onclick=()=>{if(!navigator.geolocation)return toast('Location is unavailable in this browser.');navigator.geolocation.getCurrentPosition(p=>{if(locationMarker)map.removeLayer(locationMarker);locationMarker=L.circle([p.coords.latitude,p.coords.longitude],{radius:p.coords.accuracy,color:'#3087ba',fillOpacity:.15}).addTo(map).bindPopup(`GPS accuracy: approximately ${Math.round(p.coords.accuracy)} m`);map.setView(locationMarker.getLatLng(),16)},e=>toast(e.message),{enableHighAccuracy:true,timeout:15000});};
$('#account').onclick=async()=>{if(user&&(geometryEditor?.pending||fieldTools?.pending||busy||layoutPending||styleSaves.size||saves.state().failed||queue.length||layers.some(l=>(!l.saved&&!isLocalGeoTIFF(l))||l.saving)))return toast('Finish pending imports and saves before signing out.');if(user){const {error}=await db.auth.signOut();if(error)return toast(errorText(error));clearMap();activeMap=null;$('#map-select').innerHTML='<option value="">Unsaved map</option>';syncProject();queue=[];renderQueue();toast('Signed out.')}else registration.open(false);};
const socialAuth=installSocialAuth({db,url:SUPABASE_URL,key:SUPABASE_KEY,notify:toast,openAccount:u=>{user=u;accountProfile.open();},canLeave:()=>!(geometryEditor?.pending||fieldTools?.pending||busy||layoutPending||styleSaves.size||saves.state().failed||queue.length||layers.some(l=>(!l.saved&&!isLocalGeoTIFF(l))||l.saving))});
const registration=installRegistration(db,{socialAuth});
const signupConsent=installSignupConsent({db,getUser:()=>user,onSaved:u=>{user=u;homeUI?.refresh();}});
const accountProfile=installAccountProfile({db,socialAuth,getUser:()=>user,onSaved:u=>{user=u;homeUI?.refresh();}});
$('#account-profile').onclick=()=>accountProfile.open();
let browserBackup,browserProjects=[];
$('#browser-projects').onclick=async()=>{
 if(!user||busy||layoutPending||styleSaves.size||queue.length||layers.some(l=>(!l.saved&&!isLocalGeoTIFF(l))||l.saving))return toast('Finish current imports and saves first.');
 try{
  browserBackup??=createLocalWorkspace();const {data,error}=await browserBackup.from('maps').select('*').order('created_at');if(error)throw error;
  browserProjects=data;$('#browser-project').innerHTML=data.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
  $('#browser-import-status').textContent=data.length?'Choose a map to copy.':'No saved maps were found in this browser.';$('#browser-import-submit').disabled=!data.length;$('#browser-import').showModal();
 }catch(e){toast(errorText(e));}
};
$('#browser-import-form').onsubmit=async e=>{
 e.preventDefault();if(busy||!user)return;
 const project=browserProjects.find(p=>p.id===$('#browser-project').value);if(!project)return;
 setBusy(true,'Copying browser map to your account…');$('#browser-import-submit').disabled=true;
 try{
  const id=await transferProject(browserBackup,db,project,user.id,message=>$('#browser-import-status').textContent=message,currentWorkspace?.id);
  maps=await listMaps();$('#browser-import').close();setBusy(false);await loadMap(id);toast('Map copied to your account. The browser backup is unchanged.');
 }catch(e){$('#browser-import-status').textContent=errorText(e);}
 finally{setBusy(false);$('#browser-import-submit').disabled=false;}
};
async function listMaps(){
 if(!LOCAL_TESTING&&workspaceContext&&!currentWorkspace){$('#map-select').innerHTML='<option value="">No map selected</option>';return [];}
 let result;if(isPermissionReadOnly())result={data:await publishedProjects(db)};else{let request=db.from('maps').select('*');if(!LOCAL_TESTING&&currentWorkspace)request=request.eq('workspace_id',currentWorkspace.id);result=await request.order('created_at');}
 if(result.error)throw result.error;const data=!LOCAL_TESTING&&workspaceContext?(result.data||[]).filter(m=>m.workspace_id===currentWorkspace?.id):result.data||[];
 $('#map-select').innerHTML='<option value="">Unsaved map</option>'+data.map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('');if(activeMap)$('#map-select').value=activeMap.id;return data;
}
const accountUI=installAccounts(db,()=>user,document,{getWorkspace:()=>currentWorkspace,getContext:()=>workspaceContext||{},onChanged:refreshWorkspaces,canOpen:()=>isAdmin()&&canChangeWorkspaceAccess(),canAcceptInvitation:()=>!!user&&canChangeWorkspaceAccess()});
function canChangeWorkspaceAccess(){if(workspacePending()){toast('Finish pending edits and saves before changing workspace access.');return false;}return true;}
const storageUsage=installStorageUsage(db,{getWorkspace:()=>currentWorkspace});
$('#storage-usage-button').onclick=()=>accountProfile.open('usage');
let platformRouteOpened=false;
const platformAdmin=installPlatformAdmin(db,{isPlatform:()=>!!workspaceContext?.platform_admin,canOpen:()=>{if(workspacePending()){toast('Finish pending edits and saves before opening platform administration.');return false;}return true;},manageCompany:(id,section)=>accountUI.openWorkspace(id,section),onChanged:refreshWorkspaces});
$('#platform-admin').onclick=()=>platformAdmin.open();
const passwordSetup=installPasswordSetup(db,authLink,()=>user,toast);
let sessionEndedDialog;
const singleSession=LOCAL_TESTING?null:installSingleSession({db,onRevoked:async()=>{
 for(const d of document.querySelectorAll('dialog[open]'))d.close();
 sessionEndedDialog=document.createElement('dialog');sessionEndedDialog.className='session-ended';sessionEndedDialog.innerHTML='<h2>Signed out</h2><p>Your account was signed in on another device.</p><p role="status">Closing this session…</p>';sessionEndedDialog.addEventListener('cancel',e=>e.preventDefault());document.body.append(sessionEndedDialog);sessionEndedDialog.showModal();
 clearMap();activeMap=null;queue=[];renderQueue();await releaseCache.clear();
},onSignedOut:()=>location.replace('/maps/?session_replaced=1'),onError:()=>{if(sessionEndedDialog)sessionEndedDialog.querySelector('[role=status]').textContent='Reconnecting to finish signing out…';}});
let maps=[];db.auth.onAuthStateChange((event,session)=>{const previousUser=user;user=session?.user||null;if(!LOCAL_TESTING&&user?.app_metadata?.fieldmaps_app_only===true){location.replace('/maps/operator.html');return;}singleSession?.onSession(session);appearance.setUser(user);if(previousUser?.id!==user?.id){analyticsMeter?.clear();if(previousUser?.id||!user)void releaseCache.clear();}authReady=true;if(!LOCAL_TESTING)setTimeout(()=>void socialAuth.finish(user).catch(e=>toast('Could not verify sign-in: '+errorText(e))),0);$('#account-profile').hidden=!user;if(previousUser?.id!==user?.id)accountProfile.close();if(user)setTimeout(()=>accountProfile.restore(),0);registration.restoreSession(user);if(!LOCAL_TESTING&&event!=='TOKEN_REFRESHED'&&event!=='USER_UPDATED')setTimeout(()=>void signupConsent.check(user),0);if(previousUser?.id!==user?.id)maps=[];if(previousUser?.id!==user?.id){storageUsage.close();platformAdmin.close();layerBin.close();accountUI.close();workspaceContext=null;currentWorkspace=null;}updateAccess();$('#coming-soon').hidden=LOCAL_TESTING||!!user;if(!user){registration.reset();platformAdmin.close();accountUI.close();workspaceContext=null;currentWorkspace=null;renderWorkspaces();}if(previousUser&&(previousUser.id!==user?.id||previousUser.app_metadata?.maps_role!==user?.app_metadata?.maps_role)){clearMap();activeMap=null;queue=[];renderQueue();syncProject();}if(!LOCAL_TESTING)setTimeout(()=>passwordSetup.onSession(event,session),0);$('#browser-projects').hidden=true;$('#account').innerHTML=user?'Sign out ↗':'Sign in ↗';homeUI?.refresh();$('#cloud-state').textContent=LOCAL_TESTING?'Testing · saved in this browser':user?(workspaceContext?.platform_admin?'Platform admin':currentWorkspace?currentWorkspace.name+' · '+currentWorkspace.role:'Cloud workspace'):'Sign in to save maps';refreshSaveStatus();if(user)setTimeout(async()=>{try{if(!LOCAL_TESTING&&db.rpc){await loadWorkspaces();updateAccess();}maps=await listMaps();homeUI?.refresh();}catch(e){toast(errorText(e));}},0);});
let editingProject=false,newMapFolder=null;
function syncProject(){
 document.title=activeMap?.name?activeMap.name+' — FieldMaps':'DrillOps FieldMaps';
 updateAccess();refreshEditMode();
 photoLocations?.refresh();
 projectControls?.refresh();mapPresence?.refresh();
 supportingFiles?.refresh();
 homeUI?.refresh();
 refreshCoordinateDisplay();mapContext?.close();mapComparison?.close();
 refreshSaveStatus();
 const copyMap=$('#copy-map-data');if(copyMap)copyMap.hidden=!activeMap||(!isPermissionReadOnly())||activeMap.map_settings?.allowDuplicate===false;
 $('#open-table').hidden=isPermissionReadOnly()&&activeMap?.map_settings?.table?.enabled===false;
 $('#project-settings').disabled=!activeMap||!isAdmin();$('#project-settings').hidden=!isAdmin();
 $('#map-name').textContent=activeMap?.name||'Untitled map';
 $('#project-default').textContent=activeMap?.default_crs?`Default CRS: ${activeMap.default_crs_label||activeMap.default_crs}`:'No default CRS set';
}
function renderProjectCRS(){
 const words=$('#project-crs').value.toLowerCase().trim().replace('epsg:','').split(/\s+/);
 const matches=crsList.filter(c=>words.every(w=>(c.code+' '+c.name).toLowerCase().includes(w))).slice(0,60);
 $('#project-crs-options').innerHTML=matches.map(c=>`<option value="${esc(c.code+' — '+c.name)}"></option>`).join('');
}
$('#project-crs').oninput=renderProjectCRS;
function openProject(edit=false,fromImport=false,destination=null){
 if(isPermissionReadOnly()||(edit&&!isAdmin()))return;
 if(geometryEditor?.pending||fieldTools?.pending||(busy&&!fromImport)||layoutPending||styleSaves.size||saves.state().failed||layers.some(l=>l.saving))return toast('Wait for the current import or save to finish.');
 if(!user){$('#auth').showModal();return;}
 if(!edit&&activeMap&&(layers.some(l=>!l.saved&&!isLocalGeoTIFF(l))||queue.length))return toast('Finish queued imports and save or remove unsaved layers before creating another map.');
 editingProject=edit;newMapFolder=destination;$('#name-form').reset();$('#project-error').textContent='';
 $('#project-dialog-title').textContent=edit?'Map settings':'New map';
 $('#delete-project').hidden=!edit||!isAdmin();
 $('#new-name').value=edit?activeMap.name:'';
 $('#project-crs').value=edit?(activeMap.default_crs_label||activeMap.default_crs||''):'';
 renderProjectCRS();$('#name-dialog').showModal();
}
$('#new-map').onclick=()=>openProject();
$('#project-settings').onclick=()=>openProject(true);
$('#delete-project').onclick=async()=>{
 if(!editingProject||!activeMap||!isAdmin()||busy||syncing||$('#save-project').disabled)return;
 if(workspacePending()||saves.state().pending)return toast('Save or discard pending edits and imports before deleting this map.');
 const project=activeMap;
 if(!window.confirm(`Are you sure you want to delete “${project.name}”? This permanently removes the map, its layers and features, attachments, uploaded files, previews and published releases. This cannot be undone. Files shared with other maps and copies already downloaded to devices are kept.`))return;
 const button=$('#delete-project');button.disabled=true;$('#save-project').disabled=true;$('#project-error').textContent='';setBusy(true,'Deleting map…');
 try{
  await deleteMapCompletely(db,project.id,{local:LOCAL_TESTING});
  clearMap();activeMap=null;maps=maps.filter(p=>p.id!==project.id);$('#map-select').querySelectorAll('option').forEach(o=>{if(o.value===project.id)o.remove();});$('#map-select').value='';syncProject();homeUI?.refresh();$('#name-dialog').close();toast('Map deleted.');
 }catch(e){$('#project-error').textContent=errorText(e);}
 finally{button.disabled=false;$('#save-project').disabled=false;setBusy(false);}
};
$('#name-form').onsubmit=async e=>{
 e.preventDefault();if(editingProject&&!isAdmin())return;const button=$('#save-project');if(button.disabled)return;
 $('#project-error').textContent='';button.disabled=true;
 try{
  const name=$('#new-name').value.trim();if(!name)throw Error('Enter a map name.');
  const payload={name,...projectCRS($('#project-crs').value,crsList)};if(!editingProject&&!LOCAL_TESTING){if(!currentWorkspace)throw Error('Select a workspace first.');payload.workspace_id=currentWorkspace.id;}
  const request=editingProject?db.from('maps').update(payload).eq('id',activeMap.id):db.from('maps').insert(payload);
  const {data,error}=await request.select().single();if(error)throw error;
  let folderWarning='';
  if(!editingProject&&newMapFolder){
   try{await homeUI.assignFolder(newMapFolder,data.id);}
   catch{folderWarning='Map created in All maps. The folder could not be updated.';}
   newMapFolder=null;
  }
  if(!editingProject&&activeMap)clearMap();
  activeMap=data;if(!editingProject)mapEditing=true;await saveLayout();syncProject();$('#name-dialog').close();
  maps=await listMaps();homeUI?.visited(activeMap.id);homeUI?.close();toast(folderWarning||(editingProject?'Map settings saved.':'Map created. Import layers or save your existing layers to this map.'));
 }catch(e){$('#project-error').textContent=errorText(e);toast(errorText(e));}finally{button.disabled=false;}
};
async function ensureMap(){if(activeMap)return;if(!user){$('#auth').showModal();throw Error('Sign in, then select Save on the layer.');}openProject(false,true);throw Error('Create a map, then select Save on the layer.');}
async function saveLayer(l,progress=()=>{}){if(!LOCAL_TESTING&&isLocalGeoTIFF(l)){l.localOnly=true;renderLayers();toast('GeoTIFF stays on this device for this session. It is not saved or published to the cloud.');return;}if(!canEditLayer(l))throw Error('This account cannot save changes to this layer.');if(l.saving)return;await ensureMap();if(l.saved){if(l.saveError&&l.kind==='vector'&&!l.metadata?.spreadsheet_table){l.saving=true;refreshSaveStatus();try{await readSavedVector(db,l);renderLayers();}catch(e){l.saveError=e;throw e;}finally{l.saving=false;refreshSaveStatus();}}return;}l.saving=true;l.saveError=null;refreshSaveStatus();const reused=l.sourceUpload?.paths,paths=reused?[...reused]:[],uploaded=[];try{
 if(l.kind==='vector'&&['DXF','DWG'].includes(l.metadata?.format)){const repaired=await repairDXFLayer(l.fc);if(repaired){const previous=rendered.get(l.id);if(previous)map.removeLayer(previous);rendered.set(l.id,makeLayer(l));syncStack();progress(`Repaired ${repaired} CAD hatch ${repaired===1?'boundary':'boundaries'}; preserving all features…`);}}
 if(!LOCAL_TESTING)for(const file of l.files||[])if(!file.localOnlyArchive&&!isArchiveFile(file))await assertCloudFile(file);
 if(!LOCAL_TESTING&&(l.files||[]).some(f=>f.size>CLOUD_FILE_LIMIT))throw Error('Cloud storage currently accepts files up to 50 MB each.');
 toast(LOCAL_TESTING?'Saving original files and layer in this browser…':'Saving original files and layer to Supabase…');const prefix=`${user.id}/${crypto.randomUUID()}`;
 let fileNumber=0;for(const file of reused?[]:(l.files||[]).filter(f=>LOCAL_TESTING||(!f.localOnlyArchive&&!isArchiveFile(f)))){progress(`${LOCAL_TESTING?'Saving':'Uploading'} original file ${++fileNumber} of ${l.files.length}: ${file.name}`);const path=`${prefix}/${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;if(!LOCAL_TESTING)await registerUpload(db,activeMap.id,path);const{error}=await db.storage.from('gis-files').upload(path,file,{contentType:file.type||'application/octet-stream'});if(error)throw error;paths.push(path);uploaded.push(path);}
 progress('Saving layer details and display preview…');const payload={map_id:activeMap.id,name:l.name,kind:l.kind,source_crs:l.source_crs,vertical_datum:l.vertical_datum,metadata:{...l.metadata,crs_label:l.crsLabel},color:l.color,opacity:l.opacity??.85,visible:l.visible!==false,bounds:l.bounds,original_paths:l.kind==='vector'?attachmentPaths(l.fc,paths):paths};let newID;
 if(l.metadata?.xyz||l.metadata?.spreadsheet_table){if(l.metadata?.spreadsheet_table)payload.feature_count=l.fc.features.length;const{data,error}=await db.from('layers').insert(payload).select().single();if(error)throw error;newID=data.id;}else if(l.kind==='vector'){const{data,error}=await db.rpc('import_vector',{p_layer:payload,p_features:l.fc.features});if(error)throw error;newID=data;}else{const path=`${prefix}/display.png`;if(!LOCAL_TESTING)await registerUpload(db,activeMap.id,path);const {error:uploadError}=await db.storage.from('gis-files').upload(path,l.blob,{contentType:'image/png'});if(uploadError)throw uploadError;paths.push(path);uploaded.push(path);const{data,error}=await db.from('layers').insert({...payload,raster_path:path}).select().single();if(error)throw error;newID=data.id;}
 if(l.kind==='raster'&&!l.metadata?.xyz)l.raster_path=paths.at(-1);
 const oldID=l.id;replaceTreeId(oldID,newID);explorer?.rekey(oldID,newID);l.id=newID;l.saved=true;l.original_paths=payload.original_paths;if(l.sourceUpload)l.sourceUpload.paths=[...paths];rendered.set(l.id,rendered.get(oldID));rendered.delete(oldID);mapComponents?.rekey(oldID,newID);await saveLayout();if(l.kind==='vector'&&!LOCAL_TESTING&&!l.metadata?.spreadsheet_table)await readSavedVector(db,l);renderLayers();updateEmpty();toast(LOCAL_TESTING?'Saved in this browser.':'Draft saved. Use SYNC to publish to the phone app.');
 }catch(e){l.saveError=e;if(!l.saved&&uploaded.length)await db.storage.from('gis-files').remove(uploaded);throw e;}finally{l.saving=false;refreshSaveStatus();}}
function clearMap(){spreadsheetSync?.reset();mapEditing=false;scene3D?.close();expandedLayerRows.clear();mapSelection?.reset();document.querySelector('.route-panel')?.close();featureExtract?.reset();mapContext?.close();mapComparison?.close();explorer?.reset();fieldTools?.reset();geometryEditor?.reset();saves.clear();syncDirty=false;syncError=false;layerTree=[];for(const l of rendered.values())map.removeLayer(l);releaseLayerRenderers(map,layers);rendered.clear();for(const l of layers)if(l.url?.startsWith('blob:'))URL.revokeObjectURL(l.url);layers=[];if(preview){map.removeLayer(preview);preview=null;}renderLayers();updateEmpty();}
async function loadMap(id){if(!id){$('#map-select').value=activeMap?.id||'';return;}if(projectControls?.saving||geometryEditor?.pending||fieldTools?.pending||busy||layoutPending||styleSaves.size||saves.state().failed||layers.some(l=>l.saving)){$('#map-select').value=activeMap?.id||'';return;}if(layers.some(l=>!l.saved&&!isLocalGeoTIFF(l))||queue.length){toast('Finish queued imports and save or remove unsaved layers before switching or refreshing maps.');$('#map-select').value=activeMap?.id||'';return;}setBusy(true,'Opening map…');try{if(isPermissionReadOnly()){const project=maps.find(p=>p.id===id);if(!project)throw Error('Choose an assigned published map.');const result=await publishedLayers(db,project,{userId:user.id});clearMap();activeMap=result.project;layerTree=normaliseTree(readLayout(),result.layers.map(l=>l.id));result.layers.forEach(l=>addLayer(l,false));renderLayers();updateEmpty();syncProject();$('#map-select').value=id;fit();void reportWebDevice(db,currentWorkspace?.id,project.release_id);return;}const loaded=await draftLayers(db,{id},{userId:user.id});clearMap();activeMap=maps.find(m=>m.id===id);layerTree=normaliseTree(readLayout(),loaded.map(l=>l.id));loaded.forEach(l=>addLayer(l,false));renderLayers();updateEmpty();if(JSON.stringify(readLayout())!==JSON.stringify(LOCAL_TESTING?serialiseTree(layerTree):cloudLayout(layerTree,layers)))await saveLayout();syncProject();$('#map-select').value=id;fit();setTimeout(checkSpreadsheets,0);toast(LOCAL_TESTING?'Map refreshed from this browser.':'Map refreshed from Supabase.');}catch(e){toast(errorText(e));}finally{setBusy(false);}}
$('#map-select').onchange=e=>loadMap(e.target.value);$('#refresh').onclick=async()=>{if(!user){$('#auth').showModal();return;}try{maps=await listMaps();if(activeMap)await loadMap(activeMap.id);else toast('Choose a map.');}catch(e){toast(errorText(e))}};
renderLayers();
window.addEventListener('beforeunload',e=>{if(projectControls?.saving||geometryEditor?.pending||fieldTools?.pending||busy||layoutPending||queue.length||styleSaves.size||saves.state().failed||layers.some(l=>(!l.saved&&!isLocalGeoTIFF(l))||l.saving)){e.preventDefault();e.returnValue='';}});

function updateAccess(){refreshEditMode();supportingFiles?.refresh();document.body.classList.toggle('viewer-mode',isReadOnly());document.body.classList.toggle('admin-mode',isAdmin());$('#storage-usage-button').hidden=LOCAL_TESTING||!currentWorkspace;$('#platform-admin').hidden=LOCAL_TESTING||!workspaceContext?.platform_admin;$('#people').hidden=LOCAL_TESTING||!isAdmin();$('#project-settings').hidden=!isAdmin();$('#workspace-invitations').hidden=!user||!workspaceContext?.invitations?.length;$('#open-annotation').hidden=!isAdmin();$('#open-drawing').hidden=isReadOnly();toolMenus?.refresh();}
async function saveStylePart(l,key,value,{quiet=false}={}){if(!canEditLayer(l))throw Error('This layer is read only.');const card=[...document.querySelectorAll('.layer-card')].find(c=>c.dataset.id===l.id);if(!card)throw Error('Layer is no longer open.');await changeLayerStyle({target:{closest:()=>card,dataset:{action:key},value}});renderLayers();if(saves.state().failed)throw Error('Changed here, but cloud saving failed. Use Retry before SYNC.');if(!quiet)toast(l.saved?'Settings saved. SYNC to publish these defaults.':'Settings applied. Save the layer to keep them.');}
function openAnnotationSettings(l){if(!canEditLayer(l))return;editAnnotation(l,{canAnnotate:()=>isAdmin()&&!isReadOnly(),save:async(layer,values)=>{const next={...layer,name:values.name,fc:structuredClone(layer.fc)};next.fc.features[0].properties.note=values.note;if(values.url!==undefined)next.fc.features[0].properties.url=values.url;next.metadata={...layer.metadata,annotation:{...layer.metadata.annotation},style:values.style||layer.metadata.style};await replaceLayer(layer,next,true);if(values.opacity!==undefined)await saveStylePart(layer,'opacity',values.opacity);await changeLayerStyle({target:{closest:()=>[...document.querySelectorAll('.layer-card')].find(c=>c.dataset.id===layer.id),dataset:{action:'color'},value:values.color}});renderLayers();},remove:trashLayer});}
explorer=installMapExplorer({saveAttributes:async(layer,fc,fieldTypes={},removedFields=[])=>{if(!canCreate()||!layers.includes(layer)||!canEditLayer(layer)||layer.saving)throw Error('This layer is read only or busy.');await replaceLayer(layer,{...layer,fc,metadata:{...layer.metadata,field_types:updatedFieldTypes(layer.metadata?.field_types,fieldTypes,removedFields)}},true);toast(layer.saved?'Table changes saved.':'Table changes applied. Save the layer to keep them.');},onZoom:(layer,feature)=>{if(!scene3D?.active)return false;scene3D.focus(layer,feature);return true;},canOpenTable:()=>!isPermissionReadOnly()||activeMap?.map_settings?.table?.enabled!==false,L,map,getLayers:()=>layers,isVisible,canEdit:canEditLayer,redraw:redrawLayer,saveStyle:saveStylePart,onGroupChange:changeFeatureGroup,renderInfo:(l,f)=>popup(f,l),showInfo:(title,content)=>{identifyActive=true;$('#identify').setAttribute('aria-pressed','true');$('#feature-info').hidden=false;$('#feature-info-title').textContent=title;$('#feature-info-content').replaceChildren(content);}});
fieldTools=installFieldTools({L,map,canAnnotate:()=>isAdmin()&&!isReadOnly(),hasProject:()=>!!activeMap,onAnnotation:async({name,color,opacity,style,type,feature,bounds})=>{if(!isAdmin()||isReadOnly())throw Error('Click Edit map to add annotations.');const l={id:crypto.randomUUID(),name,color,kind:'vector',source_crs:'EPSG:4326',crsLabel:'WGS 84 · annotation',vertical_datum:'Not applicable',metadata:{annotation:{type},style:style||{}},opacity:opacity??.9,visible:true,saved:false,files:[],bounds,fc:{type:'FeatureCollection',features:[feature]}};addLayer(l);try{await saveLayer(l);}catch(error){toast('Annotation added; use Save or Retry: '+errorText(error));}},notify:toast});
$('#open-table').onclick=()=>explorer.openTable();$('#open-search').onclick=()=>photoLocations?.openSearch();$('#open-filter').onclick=()=>explorer.openFilter();$('#open-measure').onclick=()=>{mapSelection?.reset();featureExtract?.reset();document.querySelector('.route-panel')?.close();mapComparison?.close();if(geometryEditor?.active)return toast('Close drawing tools first.');identify(false);fieldTools.open('measure');};$('#open-annotation').onclick=()=>{mapSelection?.reset();featureExtract?.reset();document.querySelector('.route-panel')?.close();mapComparison?.close();if(geometryEditor?.active)return toast('Close drawing tools first.');identify(false);fieldTools.open('annotation');};
document.addEventListener('copy',e=>{if(isPermissionReadOnly()&&activeMap?.map_settings?.allowDuplicate===false)return;if(/INPUT|TEXTAREA/.test(e.target.tagName)||e.target.isContentEditable||window.getSelection()?.toString())return;const feature=explorer?.selectedFeature();if(!feature||!e.clipboardData)return;e.preventDefault();e.clipboardData.setData('text/plain',JSON.stringify(feature));toast('Feature copied. Right-click the map and choose Paste here.');});
mapComparison=installMapCompare({L,map,getLayers:()=>flattenTree(layerTree).map(id=>layers.find(l=>l.id===id)).filter(Boolean),getLayer:l=>rendered.get(l.id),getPane:l=>map.getPane(l._pane),isVisible,onDisplay:refreshLabels,onChange:active=>$('#open-compare').setAttribute('aria-pressed',String(active))});
function openCompare(){if(geometryEditor?.active||fieldTools?.pending)return toast('Finish the current drawing or measurement before comparing.');identify(false);mapComparison.open();}
$('#open-compare').onclick=()=>mapComparison.active?mapComparison.close():openCompare();
function contextEditable(){return !!activeMap&&!!user&&isAdmin()&&!isReadOnly()&&!busy&&!syncing&&!geometryEditor?.active&&!fieldTools?.pending;}
async function saveContextLayer(l){
 if(!contextEditable())throw Error('Select a saved map with editing access and finish pending edits first.');
 addLayer(l);try{await saveLayer(l);}catch(error){toast('Added to the map; use Save or Retry: '+errorText(error));}
}
function contextLayer(name,fc,bounds,metadata={}){return {id:crypto.randomUUID(),name,fc,bounds,metadata:{style:{},...metadata},kind:'vector',source_crs:'EPSG:4326',crsLabel:'WGS 84',vertical_datum:'Not applicable',color:'#ce6359',opacity:.9,visible:true,saved:false,files:[]};}
async function addMapComment(at,initial=''){
 mapComparison?.close();
 if(!contextEditable())throw Error('Select a saved map with editing access and finish pending edits first.');
 const projectID=activeMap.id,dialog=document.createElement('dialog');dialog.innerHTML='<form><div class="dialog-heading"><h2>Add comment</h2><button type="button" aria-label="Close comment">×</button></div><label>Comment<textarea required maxlength="1000" rows="4" placeholder="Write a comment about this location"></textarea></label><p class="error" role="alert"></p><div class="dialog-actions"><button type="submit" class="primary">Save comment</button></div></form>';document.body.append(dialog);dialog.querySelector('textarea').value=initial;dialog.querySelector('[type=button]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
 dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();const button=dialog.querySelector('[type=submit]');button.disabled=true;try{if(activeMap?.id!==projectID)throw Error('The map changed. Close this comment and select its map.');const note=dialog.querySelector('textarea').value.trim();if(!note)throw Error('Enter a comment.');const fc={type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:[at.lng,at.lat]},properties:{note,author:user?.email||'',created_at:new Date().toISOString()}}]};await saveContextLayer(contextLayer('Comment · '+note.slice(0,50),fc,[at.lng,at.lat,at.lng,at.lat],{annotation:{type:'note'},comment:true}));dialog.close();}catch(error){dialog.querySelector('.error').textContent=error.message;}finally{button.disabled=false;}};dialog.showModal();
}
mapContext=installMapContext({map,coordinates:coordinatesAt,canEdit:contextEditable,notify:toast,comment:addMapComment,compare:openCompare,measure:(type,at)=>{mapComparison?.close();if(geometryEditor?.active||fieldTools?.pending)return toast('Finish the current drawing or annotation first.');identify(false);fieldTools.open('measure','note',{type,at});},paste:async(text,at)=>{if(!contextEditable())throw Error('Select a saved map with editing access first.');if(!text.trim())throw Error('The clipboard is empty. Copy a feature or text first.');const result=pastedFeatures(text,at);if(result)await saveContextLayer(contextLayer('Pasted features',result.fc,result.bounds));else{if(text.length>1000)throw Error('Paste GeoJSON features or a comment of up to 1,000 characters.');await addMapComment(at,text);}}});
updateAccess();explorer.refresh();

async function openDrawing(target){
 if(target?._load)await target._load();
 if(target?.metadata?.routing?.waypoints?.length>=2)return editSavedRoute(target);
 mapSelection?.reset();document.querySelector('.route-panel')?.close();
 featureExtract?.reset();
 mapComparison?.close();
 if(isReadOnly()||busy||syncing)return;
 if(fieldTools?.pending)return toast('Finish the current annotation first.');
 if(!activeMap){await ensureMap();return;}
 fieldTools?.reset();identify(false);
 if(!geometryEditor){const {installGeometryEditor}=await import('./geometry-editor.js');geometryEditor=installGeometryEditor({L,map,getEngine:gdal,getLayers:()=>layers,isVisible,canEdit:l=>canEditLayer(l)&&!busy&&!syncing,notify:toast,onPreviewLayer:l=>{geometryEditingId=l?.id||null;syncStack();},save:async(old,values)=>{
  if(!canEditLayer(old))throw Error('Your account cannot edit this layer.');
  setBusy(true,'Saving drawing…');
  try{if(old&&!values.fc.features.length){const result=await selectionDeletion.delete(old.fc.features.map((_,index)=>({layer:old,index})));if(result.errors.length)throw Error(result.errors.join(' '));await saveLayout();explorer?.reset();updateEmpty();}
  else if(old){await replaceLayer(old,{...old,...values},true);if(old.color!==values.color)await saveStylePart(old,'color',values.color);if(old.opacity!==values.opacity)await saveStylePart(old,'opacity',values.opacity);if(!old.saved)await saveLayer(old);}
  else{const l={id:crypto.randomUUID(),...values,kind:'vector',source_crs:'EPSG:4326',crsLabel:'WGS 84 · drawn on map',vertical_datum:'RL',metadata:{...values.metadata,manual:true},color:values.color,opacity:values.opacity,visible:true,saved:false,files:[]};addLayer(l);try{await saveLayer(l);}catch(e){if(l.saved){toast('Geometry saved; retry pending map layout saves.');return;}map.removeLayer(rendered.get(l.id));rendered.delete(l.id);layers=layers.filter(x=>x!==l);removeNode(layerTree,l.id);renderLayers();updateEmpty();throw e;}}
  renderLayers();refreshSaveStatus();}finally{setBusy(false);}
 }});}
 geometryEditor.open(target);
}
$('#open-drawing').onclick=()=>openDrawing().catch(e=>toast(errorText(e)));

workspaceLayout=installWorkspaceLayout();
const canCreate=()=>!!(LOCAL_TESTING||user)&&!isReadOnly()&&!busy&&!syncing;
async function openSavedCloudDEM(layer=null){
 if(!canCreate()||(layer&&!canEditLayer(layer)))return;const scope=analysisScope();
 const {openDEMLayer}=await import('./dem-layer-dialog.js');
 const allowed=()=>scope===analysisScope()&&canCreate()&&(!layer||(layers.includes(layer)&&canEditLayer(layer)));
 if(!allowed())return;
 openDEMLayer({layer,canEdit:allowed,onApply:async ({settings,fc,bounds,name})=>{
  if(!allowed())throw Error('Layer access changed.');
  if(layer){await replaceLayer(layer,{...layer,metadata:{...layer.metadata,cloud_dem:settings}},true);if(layer.opacity!==settings.opacity)await saveStylePart(layer,'opacity',settings.opacity);}
  else{const added=await addAnalysisResult(fc,name,{opacity:settings.opacity,vertical_datum:settings.datum,metadata:{format:'Cloud DEM',cloud_dem:settings,style:{fillOpacity:0,lineWidth:0}}});added.crsLabel='Cloud DEM';renderLayers();map.fitBounds([[bounds[1],bounds[0]],[bounds[3],bounds[2]]]);toast('DEM added to Layers. Save to keep it in this project.');}
 }});
}

function removeHiddenPoints(layer){
 const scope=analysisScope();
 const canRemove=()=>scope===analysisScope()&&canCreate()&&layers.includes(layer)&&canEditLayer(layer)&&!layer.saving;
 if(!canRemove())throw Error('Editing access required.');
 confirmRemoveHiddenPoints(layer,{
  getPlan:()=>explorer.hiddenPoints(layer),canRemove,notify:toast,
  waitForSave:async()=>{
   await styleSaves.get(layer.id);
   if(saves.state().failed)throw Error('Save failed. Retry saving before removing hidden points.');
  },
  remove:(targets,legend)=>{mapSelection?.reset();return deleteSelection(targets,false,legend);}
 });
}
layerControl=installLayerControl({spreadsheet:()=>spreadsheetSync,onRemoveHiddenPoints:removeHiddenPoints,onDelete:trashSelectedLayers,onDeleteGroup:id=>{const group=findNode(layerTree,id);return group?trashSelectedLayers(flattenTree(group.children),id):null;},onUngroup:ungroupSelectedLayers,canUngroup:ids=>ids.some(id=>parentGroup(layerTree,id)),onRename:renameLayer,onGroup:groupSelectedLayers,onMerge:mergeSelectedLayers,onStyle:styleSelectedLayers,canShowList:()=>!isReadOnly(),getLayers:()=>layers,canEdit:canEditLayer,isBusy:()=>busy||syncing,onBasemap:()=>basemapControl?.open(),onCloudDEM:openSavedCloudDEM,onAddToLibrary:layer=>addLayerToLibrary({layer,library:workspaceLibrary,getScope:analysisScope,canSave:()=>canCreate()&&canEditLayer(layer)&&layers.includes(layer),notify:toast}),onTable:l=>{if(isPermissionReadOnly()&&activeMap?.map_settings?.table?.enabled===false)return toast('The map owner has disabled the viewer table.');explorer?.openTable(l.id);},onVisibility:async(l,visible)=>{if(!layers.includes(l))return;const hidden=ancestorGroups(layerTree,l.id).filter(g=>g.visible===false);if(visible&&hidden.length){hidden.forEach(g=>g.visible=true);await saveLayout();syncStack();}await setVisibility(l,visible,$('[data-id="'+l.id+'"]'));},onAttributes:l=>{const scope=analysisScope();editFeatureAttributes(l.fc?.features||[],async changes=>{if(scope!==analysisScope()||!layers.includes(l)||!canEditLayer(l))throw Error("Layer access changed.");const fc=structuredClone(l.fc);for(const f of fc.features)Object.assign(f.properties??={},changes);await replaceLayer(l,{...l,fc},true);});},onComponents:()=>mapComponents?.show(),onError:error=>toast(errorText(error)),onCopy:async layer=>{if(isPermissionReadOnly()&&activeMap?.map_settings?.allowDuplicate===false)throw Error('The map owner has disabled copying map data.');if(layer._load)await layer._load();if(!layers.includes(layer)||!layer.fc)throw Error('No feature data is available.');await navigator.clipboard.writeText(JSON.stringify(layer.fc));toast('Layer features copied as GeoJSON.');},onDuplicate:async layer=>{if(!canCreate()||!canEditLayer(layer))throw Error('Editing access required.');if(layer._load)await layer._load();if(!layers.includes(layer)||!canCreate()||!canEditLayer(layer))throw Error('Layer access changed.');const copy={...layer,id:crypto.randomUUID(),name:layer.name+' copy',metadata:structuredClone(layer.metadata||{}),fc:layer.fc?structuredClone(layer.fc):undefined,files:[...(layer.files||[])],original_paths:[...(layer.original_paths||[])],saved:false,saving:false,saveError:null};const copiedGroups=new Map();for(const feature of copy.fc?.features||[]){delete feature.id;const group=feature.properties?._fieldmaps_group;if(group?.id){if(!copiedGroups.has(group.id))copiedGroups.set(group.id,crypto.randomUUID());group.id=copiedGroups.get(group.id);}}delete copy._pane;delete copy._load;delete copy.sourceUpload;if(layer.saved&&layer.original_paths?.length)copy.sourceUpload={paths:[...layer.original_paths]};if(copy.blob)copy.url=URL.createObjectURL(copy.blob);else if(copy.url?.startsWith('blob:')){const blob=await fetch(copy.url).then(r=>r.blob());copy.blob=blob;copy.url=URL.createObjectURL(blob);}if(!layers.includes(layer)||!canCreate()||!canEditLayer(layer))throw Error('Layer access changed.');addLayer(copy);toast('Layer duplicated. Save to keep the copy.');}});
installSidebarToggle({sidebar:$('#sidebar'),toggle:$('#mobile-layers'),collapse:$('#collapse-layers'),reopen:$('#reopen-layers'),onResize:()=>map.invalidateSize({pan:false})});
const shareButton=document.createElement('button');shareButton.type='button';shareButton.id='share-map';shareButton.textContent='↗ Share';shareButton.title='Share a view-only map link';$('#sync-project').before(shareButton);
const editMapButton=document.createElement('button');editMapButton.id='edit-map-mode';editMapButton.className='primary';editMapButton.textContent='Edit map';editMapButton.hidden=true;document.querySelector('header .sync-controls').append(editMapButton);
function refreshEditMode(){const button=document.getElementById('edit-map-mode');if(!button)return;const available=!!activeMap&&!!(LOCAL_TESTING||user)&&!isPermissionReadOnly();button.hidden=!available;button.textContent=mapEditing?'Done':'Edit map';button.setAttribute('aria-pressed',String(mapEditing));document.body.classList.toggle('map-view-mode',!!activeMap&&isReadOnly());layerControl?.refresh();}
editMapButton.onclick=async()=>{
 if(!activeMap||isPermissionReadOnly()||busy||syncing)return;
 if(mapEditing){
  if(geometryEditor?.pending||fieldTools?.pending||queue.length||projectControls?.saving)return toast('Finish or cancel the current edits before choosing Done.');
  await $('#save-draft').onclick();
  if(workspacePending()||saves.state().pending)return toast('Finish saving changes before choosing Done.');
  geometryEditor?.reset();fieldTools?.reset();mapSelection?.reset();featureExtract?.reset();mapContext?.close();
  for(const panel of document.querySelectorAll('[data-layer-panel]'))panel.hidden=true;
  mapEditing=false;
 }else mapEditing=true;
 updateAccess();refreshSaveStatus();renderLayers();projectControls?.refresh();
};
shareButton.onclick=()=>{const project=activeMap;openShareMap({db,project,local:LOCAL_TESTING,canEdit:()=>activeMap===project&&!isPermissionReadOnly()}).catch(e=>toast(errorText(e)));};
$('#sidebar').addEventListener('click',event=>{if((event.shiftKey||event.ctrlKey||event.metaKey)&&event.target.closest('.layer-card,.group-heading')&&activeMap&&!mapEditing&&!isPermissionReadOnly()&&!busy&&!syncing){mapEditing=true;updateAccess();layerControl?.setMode?.('list');}},true);
function checkSpreadsheets(){
 if(!document.hidden)spreadsheetSync?.poll().catch(e=>console.warn('Spreadsheet check unavailable',e));
}
spreadsheetSync=createSpreadsheetSync({
 scope:()=>analysisScope(),layers:()=>layers,paint:()=>layerControl?.paintLinks(),
 available:()=>!!activeMap&&!!user&&!isPermissionReadOnly(),
 idle:manual=>!workspacePending()&&!syncing&&!draftSaving&&!saves.state().pending&&!geometryEditor?.active&&
  (manual||(!document.hidden&&!document.querySelector('dialog[open], [data-layer-panel]:not([hidden]), .layer-context-menu:not([hidden])'))),
 save:async(layer,fc)=>{
  layer.saving=true;setBusy(true,'Updating linked fields…');
  try{
   await replaceLayer(layer,{...layer,fc},true,true);
   if(layers.includes(layer)){explorer?.refresh();refreshLabels();toast(layer.name+' updated from spreadsheet.');}
  }finally{layer.saving=false;setBusy(false);}
 }
});
setInterval(checkSpreadsheets,30000);
document.addEventListener('visibilitychange',checkSpreadsheets);
window.addEventListener('focus',checkSpreadsheets);
const analysisScope=()=>`${user?.id||'local'}:${currentWorkspace?.id||''}:${activeMap?.id||''}`;
async function addAnalysisResult(fc,name,options={}){
 if(!canCreate())throw Error('This map is read only or busy.');
 if(geometryEditor?.pending||fieldTools?.pending)throw Error('Finish the current drawing first.');
 if(fc.raster){addLayer({id:crypto.randomUUID(),name,kind:'raster',blob:fc.blob,url:URL.createObjectURL(fc.blob),bounds:fc.bounds,source_crs:'EPSG:4326',crsLabel:'WGS 84 · heatmap',vertical_datum:'Unknown',metadata:{...options.metadata,format:'Heatmap'},color:'#d58922',opacity:.8,visible:true,saved:false,files:[]});toast('Heatmap added. Save, then Sync when ready.');return;}
 const bounds=[Infinity,Infinity,-Infinity,-Infinity];for(const f of fc.features){const b=featureBounds(f);if(b){bounds[0]=Math.min(bounds[0],b[0]);bounds[1]=Math.min(bounds[1],b[1]);bounds[2]=Math.max(bounds[2],b[2]);bounds[3]=Math.max(bounds[3],b[3]);}}
 if(!bounds.every(Number.isFinite))throw Error('The result has no usable coordinates.');
 const result={id:crypto.randomUUID(),name:name||'Analysis result',kind:'vector',fc,bounds,source_crs:'EPSG:4326',crsLabel:'WGS 84 · analysis',vertical_datum:options.vertical_datum||'RL',metadata:{manual:true,...options.metadata,style:{...options.metadata?.style}},color:options.color||'#315d49',opacity:options.opacity??.9,visible:true,saved:false,files:[]};addLayer(result);
 toast('Result added. Use Save on the new layer to keep it.');return result;
}
mapComponents=installMapComponents({getLayers:()=>layers,getScope:analysisScope,explorer});
featureExtract=installFeatureExtract({L,map,canCreate,getScope:analysisScope,onResult:addAnalysisResult,notify:toast});
const requestRoadRoute=async values=>{if(LOCAL_TESTING)throw Error('Online routing needs a connected cloud map.');if(!activeMap?.id)throw Error('Select a saved map first.');const {data,error}=await db.functions.invoke('maps-route',{body:{...values,map_id:activeMap.id}});if(error){let message='Online routing could not be reached. Check that the routing connection is set up.';try{message=(await error.context.json()).error||message;}catch{}throw Error(message);}return data;};
function editSavedRoute(layer){
 if(!canEditLayer(layer)||geometryEditor?.pending||fieldTools?.pending)return toast('Finish current edits before editing this route.');
 mapSelection?.reset();featureExtract?.reset();fieldTools?.reset();mapComparison?.close();document.querySelector('.route-panel')?.close();
 const scope=analysisScope(),original=layer.fc;
 const dialog=openRoute({L,map,initial:layer,getLayers:()=>layers.filter(l=>l!==layer),canCreate:()=>canCreate()&&canEditLayer(layer)&&layers.includes(layer)&&scope===analysisScope()&&layer.fc===original,onlineRoute:requestRoadRoute,onResult:async(fc,name,options)=>{
  if(scope!==analysisScope()||!layers.includes(layer)||layer.fc!==original||!canEditLayer(layer))throw Error('The route or map changed. Reopen the route.');
  fc=structuredClone(fc);fc.features.forEach((f,i)=>f.properties={...original.features[i]?.properties,...f.properties});
  const bs=fc.features.map(featureBounds).filter(Boolean),bounds=[Math.min(...bs.map(b=>b[0])),Math.min(...bs.map(b=>b[1])),Math.max(...bs.map(b=>b[2])),Math.max(...bs.map(b=>b[3]))];
  await replaceLayer(layer,{...layer,name,fc,bounds,metadata:{...layer.metadata,...options.metadata,style:{...layer.metadata?.style,...options.metadata.style}}},true);
  if(scope!==analysisScope()||!layers.includes(layer))return;
  if(layer.color!==options.color)await saveStylePart(layer,'color',options.color);
  if(layer.opacity!==options.opacity)await saveStylePart(layer,'opacity',options.opacity);
  toast(layer.saved?'Route updated. SYNC to publish the change to operators.':'Route updated. Save the layer to keep it.');
 }});
 if(dialog){map.removeLayer(rendered.get(layer.id));dialog.addEventListener('close',()=>{if(layers.includes(layer)&&isVisible(layer))rendered.get(layer.id)?.addTo(map);});}return dialog;
}
function runAnalysis(operation,settings=null){if(operation==='lidar'){if(!canCreate())return;if(geometryEditor?.active||fieldTools?.pending)return toast('Finish the current drawing first.');mapSelection?.reset();featureExtract?.reset();fieldTools?.reset();mapComparison?.close();document.querySelector('.route-panel')?.close();identify(false);scene3D?.close();const scope=analysisScope();import('./lidar-ui.js').then(({openLiDAR})=>{if(scope!==analysisScope()||!canCreate())return;openLiDAR({L,map,getLayers:()=>layers,canCreate:()=>canCreate()&&scope===analysisScope(),onResult:addAnalysisResult,show3D:()=>scene3D?.open()});}).catch(e=>toast(errorText(e)));return;}if(settings?.source_ids?.some(id=>!layers.some(l=>l.id===id)))return toast('An analysis source is missing. Restore it or run a new analysis with different inputs.');const scope=analysisScope();openAnalysis(operation,{initialSource:settings?.source_ids?.[0]||selectedAnalysisSource,initialSettings:settings,onPreview:fc=>{if(fc.raster){const url=URL.createObjectURL(fc.blob),preview=L.imageOverlay(url,[[fc.bounds[1],fc.bounds[0]],[fc.bounds[3],fc.bounds[2]]],{opacity:.8}).addTo(map);map.fitBounds(preview.getBounds());return ()=>{map.removeLayer(preview);URL.revokeObjectURL(url);};}const overlay=L.geoJSON(fc,{style:{color:'#d58922',weight:3,fillOpacity:.22},pointToLayer:(_f,ll)=>L.circleMarker(ll,{radius:7,color:'#d58922',fillOpacity:.7})}).addTo(map);const bounds=overlay.getBounds();if(bounds.isValid())map.fitBounds(bounds,{paddingTopLeft:[30,30],paddingBottomRight:window.innerWidth>760?[360,60]:[25,25],maxZoom:17});return ()=>map.removeLayer(overlay);},getLayers:()=>layers,canCreate:()=>canCreate()&&scope===analysisScope(),onResult:addAnalysisResult});}
const workspaceLibrary=createWorkspaceLibrary({db,getWorkspace:()=>currentWorkspace,getUser:()=>user,canManage:isAdmin,canSave:canCreate,getScope:analysisScope,local:LOCAL_TESTING});
function browseLayerLibrary(){return openDataLibrary({L,favourites:createLibraryFavourites({db,getUser:()=>user,getWorkspace:()=>currentWorkspace,local:LOCAL_TESTING}),getBounds:()=>{const b=map.getBounds();return [b.getWest(),b.getSouth(),b.getEast(),b.getNorth()];},canCreate,getScope:analysisScope,onResult:addAnalysisResult,workspaceLibrary,getUser:()=>user,getWorkspace:()=>currentWorkspace||(LOCAL_TESTING?{id:'local-library'}:null),onWorkspaceResult:async layer=>{if(layer.drawing){await handleFiles(layer.files);return;}if(!canCreate())throw Error('Map editing access required.');if(layer.blob)layer.url=URL.createObjectURL(layer.blob);addLayer(layer);toast('Library copy added. Save to keep it; Sync to publish to the phone app.');}});}
toolMenus=installToolMenus({onAddDEM:()=>openSavedCloudDEM().catch(error=>toast(errorText(error))),pipeline:()=>{if(!canCreate())return;mapSelection?.reset();featureExtract?.reset();if(document.querySelector('.route-panel'))return;if(geometryEditor?.active||fieldTools?.pending)return toast('Finish the current drawing first.');mapComparison?.close();identify(false);fieldTools?.reset();const scope=analysisScope();openPipeline({L,map,canCreate:()=>canCreate()&&scope===analysisScope(),onResult:addAnalysisResult});},pasteData:()=>{const scope=analysisScope();openPasteUpload({handleFiles,canCreate:()=>canCreate()&&scope===analysisScope()});},library:browseLayerLibrary,extractFeature:()=>{mapSelection?.reset();document.querySelector('.route-panel')?.close();if(geometryEditor?.active||fieldTools?.pending)return toast('Finish the current drawing first.');mapComparison?.close();identify(false);fieldTools?.reset();featureExtract.open();},cloud:()=>openCloudImport({handleFiles,canCreate,getScope:analysisScope}),route:()=>{mapSelection?.reset();featureExtract?.reset();if(document.querySelector('.route-panel'))return;if(geometryEditor?.active||fieldTools?.pending)return toast('Finish the current drawing first.');mapComparison?.close();identify(false);fieldTools?.reset();const scope=analysisScope();openRoute({L,map,getLayers:()=>layers,canCreate:()=>canCreate()&&scope===analysisScope(),onResult:addAnalysisResult,onlineRoute:requestRoadRoute});},home:()=>homeUI?.open(),annotate:type=>{mapSelection?.reset();featureExtract?.reset();document.querySelector('.route-panel')?.close();if(geometryEditor?.active)return toast('Close drawing tools first.');identify(false);fieldTools.open('annotation',type);},canAnnotate:()=>isAdmin()&&!isReadOnly(),canCreate,analyse:operation=>runAnalysis(operation),component:type=>type==='show'?mapComponents.show():mapComponents.open(type),draw:async mode=>{await openDrawing();geometryEditor?.setMode(mode);},uploadURL:()=>openURLUpload(handleFiles,canCreate)});
toolMenus.refresh();
async function changeFeatureGroup(id,patch){
 const selected=[];let group;for(const layer of layers)for(const [index,f] of (layer.fc?.features||[]).entries())if(f.properties?._fieldmaps_group?.id===id){selected.push({layer,index});group=f.properties._fieldmaps_group;}
 if(!group)throw Error('This group no longer exists.');
 if(!selected.every(s=>canEditLayer(s.layer)))throw Error('You need edit access to every layer in this group.');
 await updateFeatureGroups(selected,{...group,...patch});explorer.refresh();
}
async function updateFeatureGroups(selected,group){
 const scope=analysisScope();for(const layer of new Set(selected.map(s=>s.layer))){
  if(scope!==analysisScope()||!canEditLayer(layer)||!layers.includes(layer))throw Error('Map access changed. Select the features again.');
  const fc=structuredClone(layer.fc);for(const s of selected.filter(s=>s.layer===layer)){const f=fc.features[s.index];if(!f)throw Error('A selected feature changed. Select again.');f.properties??={};if(group)f.properties._fieldmaps_group=group;else delete f.properties._fieldmaps_group;}
  await replaceLayer(layer,{...layer,fc},true);
 }
 mapSelection.refresh();
}
const selectionDeletion=createSelectionDeletion({getLayers:()=>layers,getScope:analysisScope,canEdit:canEditLayer,
 replace:async(layer,values)=>{
  if(values.fc)return replaceLayer(layer,{...layer,...values},true);
  // Cleaning up previously deleted categories must not rewrite any geometries.
  if(layer.saved){
   let update=db.from('layers').update(values).eq('id',layer.id);
   if(!LOCAL_TESTING&&layer.metadata.data_revision)update=update.eq('metadata->>data_revision',layer.metadata.data_revision);
   const {error}=await update.select('id').single();
   if(error)throw error;
  }
  Object.assign(layer,values);
 },
 remove:async layer=>{
  const parent=parentGroup(layerTree,layer.id),list=parent?.children||layerTree,location={ancestors:ancestorGroups(layerTree,layer.id).map(g=>({group:{...g,children:[]},index:(parentGroup(layerTree,g.id)?.children||layerTree).indexOf(g)})),index:list.findIndex(n=>nodeId(n)===layer.id)};
  if(layer.saved){const {error}=await db.rpc('maps_layer_bin',{p_workspace:currentWorkspace?.id,p_action:'trash',p_layer:layer.id});if(error)throw error;}
  map.removeLayer(rendered.get(layer.id));rendered.delete(layer.id);layers=layers.filter(l=>l!==layer);removeNode(layerTree,layer.id);return location;
 },
 restore:async(layer,location)=>{
  if(layer.saved){const {error}=await db.rpc('maps_layer_bin',{p_workspace:currentWorkspace?.id,p_action:'restore',p_layer:layer.id,p_target:activeMap.id});if(error)throw error;}
  layers.push(layer);let list=layerTree;for(const entry of location.ancestors||[]){let group=findNode(layerTree,entry.group.id);if(!group){group={...entry.group,children:[]};list.splice(Math.max(0,entry.index),0,group);}list=group.children;}list.splice(Math.max(0,location.index),0,layer.id);
  const ml=makeLayer(layer);rendered.set(layer.id,ml);if(isVisible(layer))ml.addTo(map);
 }
});
async function deleteSelection(selected,undo=false,legend){
 if(!canCreate()||homeUI?.active||geometryEditor?.active||fieldTools?.pending||layoutPending||styleSaves.size||saves.state().pending||layers.some(l=>l.saving))throw Error('Finish the current edits and saves first.');
 setBusy(true,undo?'Restoring selected features…':'Deleting selected features…');
 try{
  const result=await (undo?selectionDeletion.undo():selectionDeletion.delete(selected,legend));
  if(result.count||result.legendCount){
   markSyncDirty();explorer?.reset();renderLayers();updateEmpty();await saveLayout();
   const parts=[];
   if(result.count)parts.push(result.count+' feature'+(result.count===1?'':'s'));
   if(result.legendCount)parts.push(result.legendCount+' legend entr'+(result.legendCount===1?'y':'ies'));
   const publish=!LOCAL_TESTING&&activeMap?' Done → SYNC to publish.':'';
   const hint=undo?'':mapSelection?.active?' Undo with ⌘Z / Ctrl+Z.':' Select features → Undo delete to restore.';
   toast(parts.join(' and ')+(undo?' restored.':' deleted.')+hint+publish);
  }
  if(result.errors.length)throw Error(result.errors.join(' '));
 }finally{setBusy(false);}
}
mapSelection=installMapSelection({L,map,getLayers:()=>layers,isVisible,acceptFeature:(l,f)=>!explorer||explorer.acceptFeature(l,f),canEdit:canEditLayer,notify:toast,
 onDelete:selected=>deleteSelection(selected),onUndoDelete:()=>deleteSelection([],true),canUndoDelete:()=>selectionDeletion.canUndo,
 onActivate:()=>{if(geometryEditor?.active||fieldTools?.pending){toast('Finish the current drawing first.');return false;}fieldTools?.reset();featureExtract?.reset();document.querySelector('.route-panel')?.close();mapComparison?.close();identify(false);},
 onInspect:s=>{if(s.index!==null)explorer.select(s.layer,s.index,false);else toast(s.layer.name+' · image layer');},
 onEdit:async s=>{if(s.layer.kind==='vector'){await openDrawing(s.layer);if(!s.layer.metadata?.routing)geometryEditor?.selectFeature(s.index);}else await openLayerSettings(s.layer);},
 onGroup:async selected=>{if(selected.length<2)return;const scope=analysisScope();const originals=selected.map(s=>s.layer.fc.features[s.index]);const d=toolDialog('Group selected features','<label>Group name<input name="name" value="Selected features" required maxlength="100"></label><p>Only the selected features are grouped. They stay in their original layers.</p>');d.querySelector('form').onsubmit=async e=>{e.preventDefault();const button=d.querySelector('[type=submit]');button.disabled=true;try{if(scope!==analysisScope()||selected.some((s,i)=>!canEditLayer(s.layer)||s.layer.fc.features[s.index]!==originals[i]))throw Error('The selected features changed. Close this dialog and select them again.');const name=d.querySelector('[name=name]').value.trim();if(!name)throw Error('Enter a group name.');await updateFeatureGroups(selected,{id:crypto.randomUUID(),name});d.close();}catch(error){d.querySelector('.error').textContent=error.message;}finally{button.disabled=false;}};},
 onGroupVisibility:(id,visible)=>changeFeatureGroup(id,{visible}),
 onDuplicate:async selected=>{if(!canCreate()||!selected.every(s=>layers.includes(s.layer)&&canEditLayer(s.layer)))throw Error('Select editable features first.');const copies=[],groups=new Map();for(const source of new Set(selected.map(s=>s.layer))){const fc={type:'FeatureCollection',features:selected.filter(s=>s.layer===source).map(s=>{const f=structuredClone(source.fc.features[s.index]);delete f.id;const g=f.properties?._fieldmaps_group;if(g){if(!groups.has(g.id))groups.set(g.id,crypto.randomUUID());f.properties._fieldmaps_group={...g,id:groups.get(g.id),name:g.name+' copy',visible:true};}return f;})};const bs=fc.features.map(featureBounds).filter(Boolean);const item={id:crypto.randomUUID(),name:source.name+' copy',kind:'vector',fc,bounds:[Math.min(...bs.map(b=>b[0])),Math.min(...bs.map(b=>b[1])),Math.max(...bs.map(b=>b[2])),Math.max(...bs.map(b=>b[3]))],source_crs:source.source_crs,crsLabel:source.crsLabel,vertical_datum:source.vertical_datum,metadata:structuredClone(source.metadata||{}),color:source.color,opacity:source.opacity,visible:true,saved:false,files:[],original_paths:[...(source.original_paths||[])]};addLayer(item);fc.features.forEach((_f,index)=>copies.push({layer:item,index}));}toast('Copies added. Move them into place and Save to keep them.');return copies;},
 onUngroup:async selected=>updateFeatureGroups(selected,null),
 onMove:async selected=>{const scope=analysisScope();for(const layer of new Set(selected.map(s=>s.layer))){if(scope!==analysisScope()||!layers.includes(layer)||!canEditLayer(layer))throw Error('Map access changed. Select the features again.');const fc=structuredClone(layer.fc);for(const s of selected.filter(s=>s.layer===layer))fc.features[s.index]=s.feature;const bounds=[Infinity,Infinity,-Infinity,-Infinity];for(const f of fc.features){const b=featureBounds(f);if(b){bounds[0]=Math.min(bounds[0],b[0]);bounds[1]=Math.min(bounds[1],b[1]);bounds[2]=Math.max(bounds[2],b[2]);bounds[3]=Math.max(bounds[3],b[3]);}}await replaceLayer(layer,{...layer,fc,bounds},true);}mapSelection.refresh();},
 onAttributes:selected=>{const scope=analysisScope();editFeatureAttributes(selected.map(s=>s.layer.fc.features[s.index]),async changes=>{if(scope!==analysisScope()||!selected.every(s=>canEditLayer(s.layer)))throw Error('Map access changed. Select the features again.');for(const layer of new Set(selected.map(s=>s.layer))){const fc=structuredClone(layer.fc);for(const s of selected.filter(s=>s.layer===layer))Object.assign(fc.features[s.index].properties??={},changes);await replaceLayer(layer,{...layer,fc},true);}mapSelection.refresh();});},
 onConvert:async selected=>{const fc={type:'FeatureCollection',features:selected.map(s=>{const f=structuredClone(s.layer.fc.features[s.index]);if(f.properties)delete f.properties._fieldmaps_group;return f;})};await addAnalysisResult(fc,'Selected features');}
});

const quickActions=[];
function quickAction(label,run,key,enabled=()=>!homeUI?.active){toolMenus.addAction(label,run,enabled);if(key)quickActions.push({key,run,enabled});}
const chooseBasemap=value=>{const select=$('#basemap');select.value=value;select.dispatchEvent(new Event('change'));};
const measure=type=>{mapSelection?.reset();featureExtract?.reset();document.querySelector('.route-panel')?.close();if(geometryEditor?.active)return toast('Close drawing tools first.');identify(false);fieldTools.open('measure');const select=document.querySelector('[data-tool-type]');select.value=type;select.dispatchEvent(new Event('change'));};
quickAction('Open table · T',()=>explorer.openTable(),'t');
quickAction('Measure line · M',()=>measure('distance'),'m');
quickAction('Measure polygon',()=>measure('area'));
quickAction('Measure route (manual)',()=>measure('distance'));
quickAction('Edit map · Shift+E',()=>openDrawing(),'shift+e',()=>canCreate()&&!homeUI?.active);
quickAction('Zoom in · +',()=>map.zoomIn(),'+');
quickAction('Zoom out · −',()=>map.zoomOut(),'-');
quickAction('Reset view · 0',()=>$('#fit').click(),'0');
quickAction('Jump to zoom · ⌘/Ctrl+J',()=>{const value=prompt('Zoom level (0–22)',String(map.getZoom()));if(value===null)return;const n=Number(value);if(!value.trim()||!Number.isFinite(n)||n<0||n>22)return toast('Enter a zoom level from 0 to 22.');map.setZoom(n);},'mod+j');
quickAction('Search · /',()=>photoLocations?.openSearch(),'/');
quickAction('Switch basemap to Standard',()=>chooseBasemap('street'));
quickAction('Switch basemap to Satellite',()=>chooseBasemap('satellite'));
quickAction('Toggle satellite',()=>chooseBasemap($('#basemap').value==='satellite'?'street':'satellite'));
quickAction('Rename map…',()=>$('#project-settings').click(),null,()=>canCreate()&&!!activeMap&&isAdmin());
quickAction('New map',()=>$('#new-map').click(),null,()=>canCreate());
quickAction('Go to home · Shift+⌘/Ctrl+H',()=>homeUI?.open(),'mod+shift+h');
quickAction('Export as image…',()=>openPrint(true));
quickAction('Open in OpenStreetMap',()=>{const c=map.getCenter();window.open(`https://www.openstreetmap.org/#map=${Math.round(map.getZoom())}/${c.lat}/${c.lng}`,'_blank','noopener');});
quickAction('Open in Google Maps',()=>{const c=map.getCenter();window.open(`https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}`,'_blank','noopener');});
quickAction('Open in Street View',()=>{const c=map.getCenter();window.open(`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${c.lat},${c.lng}`,'_blank','noopener');});
quickAction('Export annotations to GeoJSON',()=>{const fc={type:'FeatureCollection',features:layers.filter(l=>l.metadata?.annotation).flatMap(l=>l.fc?.features||[])};if(!fc.features.length)return toast('No annotations in this map.');const url=URL.createObjectURL(new Blob([JSON.stringify(fc,null,2)],{type:'application/geo+json'}));const a=document.createElement('a');a.href=url;a.download='fieldmaps-annotations.geojson';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
quickAction('Hide UI · ⌘/Ctrl+.',()=>{document.body.classList.toggle('map-ui-hidden');map.invalidateSize();},'mod+.');
quickAction('Disable / enable snap to vertices',()=>{const input=document.querySelector('.geometry-editor [data-snap]');if(!input||!geometryEditor?.active)return toast('Open Draw and edit first to change snapping.');input.checked=!input.checked;input.dispatchEvent(new Event('change'));});
quickAction('Keyboard shortcuts · ?',openShortcutGuide,'?');
quickAction('Shortcut guide',openShortcutGuide,'mod+/');

document.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||e.repeat||e.altKey||e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]'))return;if(e.key==='Escape'&&document.body.classList.contains('map-ui-hidden')){document.body.classList.remove('map-ui-hidden');map.invalidateSize();return;}if(document.querySelector('dialog[open],.print-editor'))return;const key=(e.metaKey||e.ctrlKey?'mod+':'')+(e.shiftKey&&!['+','?'].includes(e.key)?'shift+':'')+e.key.toLowerCase();if(key==='mod+k'){e.preventDefault();toolMenus.openQuick();return;}const action=quickActions.find(a=>a.key===key);if(action){e.preventDefault();if(action.enabled())action.run();}});

function workspacePending(){return projectControls?.saving||geometryEditor?.pending||fieldTools?.pending||busy||layoutPending||styleSaves.size||saves.state().failed||queue.length||layers.some(l=>(!l.saved&&!isLocalGeoTIFF(l))||l.saving);}
function renderWorkspaces(){
 $('#header-project-name').textContent=currentWorkspace?.name||(LOCAL_TESTING?'Local maps':'Projects');$('#header-project-name').title=currentWorkspace?.name||'Open projects';
 $('.company-switcher').hidden=LOCAL_TESTING||!user;$('#company-select').innerHTML=(workspaceContext?.workspaces||[]).map(w=>`<option value="${esc(w.id)}">${esc(w.name)}${w.status==='suspended'?' · Suspended':''}</option>`).join('')||'<option value="">No map access</option>';
 $('#company-select').value=currentWorkspace?.id||'';$('#company-role').textContent=workspaceContext?.platform_admin?'DrillOps platform admin':currentWorkspace?`${currentWorkspace.role==='map_viewer'?'Shared map viewer':currentWorkspace.role[0].toUpperCase()+currentWorkspace.role.slice(1)} · Project`:'Accept an invitation or contact your workspace admin';
 $('#workspace-invitations').hidden=!user||!workspaceContext?.invitations?.length;$('#workspace-invitations').textContent=`Invitations (${workspaceContext?.invitations?.length||0})`;
}
let invitationLinkOpened=false;
async function loadWorkspaces(preferred){
 const accountId=user?.id;if(!accountId)return;let {data,error}=await db.rpc('workspace_context');if(user?.id!==accountId)return;if(error)throw error;if(!data?.workspaces)throw Error('Workspace access could not load. Reload the page.');
 const invitationId=new URLSearchParams(location.search).get('invitation');
 if(invitationId&&!invitationLinkOpened){invitationLinkOpened=true;const invitation=data.invitations?.find(i=>i.id===invitationId);if(invitation)setTimeout(()=>accountUI.openInvitations([invitation]),0);else if(!data.workspaces.length)toast('This invitation is unavailable or belongs to another email address.');}
 const previous=currentWorkspace;workspaceContext=data;let selected=preferred||currentWorkspace?.id;try{selected||=localStorage.getItem('drillops-company:'+accountId);}catch{}
 currentWorkspace=data.workspaces.find(w=>w.id===selected)||data.workspaces[0]||null;if(previous&&(previous.id!==currentWorkspace?.id||previous.role!==currentWorkspace?.role)){clearMap();activeMap=null;syncProject();}renderWorkspaces();updateAccess();refreshSaveStatus();if(!busy)setBusy(false);
 if(currentWorkspace)void reportWebDevice(db,currentWorkspace.id);
 if(data.platform_admin&&!platformRouteOpened&&new URLSearchParams(location.search).get('admin')==='1'){platformRouteOpened=true;platformAdmin.open();}
}
async function refreshWorkspaces(preferred){
 const previous=currentWorkspace?.id;await loadWorkspaces(preferred);if(previous!==currentWorkspace?.id){clearMap();activeMap=null;syncProject();}
 maps=await listMaps();if(activeMap&&!maps.some(m=>m.id===activeMap.id)){clearMap();activeMap=null;syncProject();}if(!activeMap&&maps.length)await loadMap(maps[0].id);setBusy(false);
}
$('#company-select').onchange=async e=>{
 if(workspacePending()){$('#company-select').value=currentWorkspace?.id||'';return toast('Save or discard pending edits before switching project.');}
 const next=workspaceContext?.workspaces.find(w=>w.id===e.target.value);if(!next)return;
 storageUsage.close();layerBin.close();accountUI.close();clearMap();activeMap=null;currentWorkspace=next;syncProject();renderWorkspaces();updateAccess();try{localStorage.setItem('drillops-company:'+user.id,next.id);}catch{}
 try{maps=await listMaps();if(maps.length)await loadMap(maps[0].id);setBusy(false);}catch(e){toast(errorText(e));}
};
$('#workspace-invitations').onclick=()=>accountUI.openInvitations(workspaceContext?.invitations||[]);



let printEditorOpen=false;
async function openPrint(quick=false){
 if(printEditorOpen)return;
 if(!user)return toast('Sign in to export your maps.');
 if(busy)return toast('Wait for the current import to finish.');
 printEditorOpen=true;
 try{const {openPrintEditor}=await import('./print-layout.js');const center=map.getCenter(),size=map.getSize();
  await openPrintEditor({workspaceId:currentWorkspace?.id,workspaceName:currentWorkspace?.name,userId:user.id,projectId:activeMap?.id,title:activeMap?.name||'DrillOps FieldMaps',description:activeMap?.description||'',center:[center.lat,center.lng],zoom:map.getZoom(),viewSize:[size.x,size.y],basemap:$('#basemap').value,basemapSettings:basemapControl?.get(),layers:flattenTree(layerTree).map(id=>layers.find(l=>l.id===id)).filter(l=>l&&isVisible(l)).map(l=>l.kind==='vector'?{...l,fc:{...l.fc,features:l.fc.features.filter(f=>!explorer||explorer.acceptFeature(l,f))}}:l),onClose:()=>{printEditorOpen=false;}},{quick});
 }catch(error){printEditorOpen=false;toast('Could not open export: '+errorText(error));}
}
for(const [label,quick] of [['Create Map',false],['Export image',true]]){const button=document.createElement('button');button.className='subtle';button.textContent=label;button.onclick=()=>openPrint(quick);toolMenus.addExport(button);}
document.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||e.repeat||printEditorOpen||homeUI?.active||document.querySelector('dialog[open]')||e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox]'))return;if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='p'){e.preventDefault();openPrint(false);}if((e.metaKey||e.ctrlKey)&&e.shiftKey&&e.key.toLowerCase()==='e'){e.preventDefault();openPrint(true);}});

mapPresence=installMapPresence({db,getProject:()=>activeMap,getUser:()=>user,local:LOCAL_TESTING});
projectControls=installProjectControls({map,basemaps:basemapControl,getProject:()=>activeMap,getLayers:()=>layers,canEdit:()=>canCreate(),onDefaultTable:id=>explorer?.openTable(id),onError:error=>toast(errorText(error)),onSave:async(project,value)=>{if(project!==activeMap||!canCreate())throw Error('Map access changed.');const {data,error}=await db.from('maps').update({map_settings:value}).eq('id',project.id).select('*').single();if(error)throw error;project.map_settings=value;if(data?.draft_revision!=null)project.draft_revision=data.draft_revision;const entry=maps.find(p=>p.id===project.id);if(entry)entry.map_settings=value;mapPresence?.refresh();markSyncDirty();refreshSaveStatus();}});
const copyMapButton=document.createElement('button');copyMapButton.id='copy-map-data';copyMapButton.hidden=true;copyMapButton.textContent='Download map data';copyMapButton.onclick=()=>downloadMapData(activeMap,layers);document.querySelector('.toolbar-menus')?.append(copyMapButton);
const mapSettingsButton=document.createElement('button');mapSettingsButton.className='square';mapSettingsButton.title='Map settings';mapSettingsButton.setAttribute('aria-label','Map settings');mapSettingsButton.textContent='⚙';mapSettingsButton.onclick=()=>projectControls.open();document.querySelector('.toolbar-menus')?.append(mapSettingsButton);

homeUI=installProjectHome({previewDb:db,previewLocal:LOCAL_TESTING,onWorkspaceSettings:()=>signupConsent.openSettings(),onProfile:()=>accountProfile.open(),paintAvatar:(el)=>accountProfile.paintAvatar(el,user),getState:()=>({user,authReady,previewAccess:!isPermissionReadOnly(),workspace:currentWorkspace,workspaces:workspaceContext?.workspaces||[],projects:!user?[]:LOCAL_TESTING?maps:maps.filter(p=>p.workspace_id===currentWorkspace?.id),active:activeMap,admin:isAdmin(),platformAdmin:!!workspaceContext?.platform_admin,invitationCount:workspaceContext?.invitations?.length||0,canCreateProjects:!!user&&user.app_metadata?.fieldmaps_account_type!=='operator',canCreate:!!(LOCAL_TESTING||user)&&!isPermissionReadOnly()&&!busy&&!syncing}),
 onOpen:async id=>{if(activeMap?.id===id){setTimeout(checkSpreadsheets,0);return;}if(workspacePending())throw Error('Return to the current map and finish pending edits or saves before switching maps.');await loadMap(id);if(activeMap?.id!==id)throw Error('Could not open this map. Refresh the map list and try again.');},
 onMapSettings:async id=>{if(!isAdmin())throw Error('Only project administrators can change map settings.');if(workspacePending())throw Error('Return to the current map and finish pending edits or saves before opening map settings.');if(activeMap?.id!==id)await loadMap(id);if(activeMap?.id!==id)throw Error('Could not open this map. Refresh and try again.');openProject(true);},
 onNew:destination=>{if(workspacePending())throw Error('Return to the current map and save or discard pending work before creating another map.');openProject(false,false,destination);},
 onWorkspace:async id=>{if(workspacePending())throw Error('Return to the current map and finish pending work before switching project.');await $('#company-select').onchange({target:{value:id}});},
 onSettings:section=>{if(workspacePending())throw Error('Finish pending map edits before changing workspace settings.');if(currentWorkspace&&isAdmin())return accountUI.openWorkspace(currentWorkspace.id,section||'people');},
 onCreateWorkspace:()=>{if(workspacePending())throw Error('Finish pending map edits first.');return createProjectDialog({db,onCreated:async id=>{await refreshWorkspaces(id);homeUI.refresh();}});},onShareProject:()=>openProjectSharing({db,project:currentWorkspace,onChanged:async()=>{await loadWorkspaces();homeUI.refresh();}}),onInvitations:()=>accountUI.openInvitations(workspaceContext?.invitations||[]),
 onAccount:async()=>{if(user&&workspacePending())throw Error('Save or discard pending work before signing out.');await $('#account').onclick();},
 onResume:()=>{document.title=activeMap?.name?activeMap.name+' — FieldMaps':'DrillOps FieldMaps';map.invalidateSize();},onRefresh:async()=>{if(!LOCAL_TESTING)await loadWorkspaces();maps=await listMaps();},
 capturePreview:async()=>{if(!activeMap||!layers.length||geometryEditor?.active||fieldTools?.drawing||busy)return null;return captureMapPreview(map);}
});
$('#header-project-name').onclick=()=>homeUI.openMaps();
$('.sidebar-brand a').onclick=e=>{e.preventDefault();homeUI.open();};
homeUI.open();
let previewTimer;
map.on('moveend layeradd layerremove',()=>{clearTimeout(previewTimer);previewTimer=setTimeout(()=>{if(!homeUI.active&&!document.hidden)void homeUI.capture();},2500);});

supportingFiles=installSupportingFiles({db,getProject:()=>activeMap,getUser:()=>user,canEdit:()=>!!activeMap&&!isReadOnly()&&(LOCAL_TESTING||!!user),local:LOCAL_TESTING,setBusy,onResize:()=>map.invalidateSize({pan:false}),onChanged:()=>{markSyncDirty();refreshSaveStatus();}});

scene3D=installMap3D({map,getLayers:()=>layers.filter(isVisible),getBasemap:()=>basemapControl.get(),acceptFeature:(layer,feature)=>!explorer||explorer.acceptFeature(layer,feature),onPick:(layer,feature)=>featureClicked(layer,feature),canOpen:()=>!busy&&!geometryEditor?.active&&!geometryEditor?.pending&&!fieldTools?.pending&&!fieldTools?.drawing,toast});

photoLocations=installPhotoLocations({L,map,getScope:()=>pinScope(user?.id,currentWorkspace?.id,activeMap?.id),getLayers:()=>layers,isVisible,acceptFeature:(layer,feature)=>!explorer||explorer.acceptFeature(layer,feature),featureSearch:()=>explorer.openSearch(),getEngine:gdal,toast,onChanged:updateEmpty,onBusy:(value)=>setBusy(value,value?'Reading photo locations…':undefined),canStart:()=>{if(busy||geometryEditor?.active||fieldTools?.pending){toast('Finish the current drawing or operation first.');return false;}scene3D?.close();return true;},download:async path=>{const {data,error}=await db.storage.from('gis-files').download(path);if(error)throw error;return data;}});

configureToolbarIcons();
quickAction('Find location',()=>photoLocations.openSearch(),'mod+f');
quickAction('Save draft',()=>$('#save-draft').click(),'mod+s',()=>!homeUI?.active&&!$('#save-draft').disabled);
quickAction('Publish / sync',()=>$('#sync-project').click(),'mod+shift+s',()=>!homeUI?.active&&!$('#sync-project').disabled);
quickAction('Photo locations and saved pins',()=>photoLocations.openPhotos(),'p');
quickAction('Toggle layers panel',()=>$('#mobile-layers').click(),'l');
quickAction('My location',()=>$('#locate').click(),'g');
quickAction('Fit all layers',()=>$('#fit').click(),'f');
quickAction('Filter features',()=>explorer.openFilter(),'x');
quickAction('Compare layers',()=>$('#open-compare').click(),'c');
quickAction('Satellite / standard',()=>chooseBasemap($('#basemap').value==='satellite'?'street':'satellite'),'b');
