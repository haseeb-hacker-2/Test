package com.haseeb.uassetgui;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Reader for Unreal Engine .uasset package headers + versioned property data.
 * Pure Java, no dependencies, so it runs unchanged on Android.
 * Format references derived from UAssetAPI (MIT, atenfyr).
 */
public class UEParser {

    public static final long UASSET_MAGIC = 0x9E2A83C1L;

    static final int V_LOAD_FOR_EDITOR_GAME = 365;
    static final int V_ADD_STRING_ASSET_REFS = 384;
    static final int V_STRUCT_GUID_IN_TAG = 441;
    static final int V_SERIALIZE_TEXT_IN_PACKAGES = 459;
    static final int V_COOKED_ASSETS_IN_EDITOR = 485;
    static final int V_PROPERTY_GUID_IN_TAG = 503;
    static final int V_NAME_HASHES_SERIALIZED = 504;
    static final int V_PRELOAD_DEPENDENCIES = 507;
    static final int V_TEMPLATE_INDEX = 508;
    static final int V_ADDED_SEARCHABLE_NAMES = 510;
    static final int V_64BIT_EXPORTMAP = 511;
    static final int V_LOCALIZATION_ID = 516;
    static final int V_ADDED_PACKAGE_OWNER = 518;
    static final int V_NON_OUTER_PACKAGE_IMPORT = 520;

    static final int V5_OPTIONAL_RESOURCES = 1003;
    static final int V5_REMOVE_EXPORT_PKG_GUID = 1005;
    static final int V5_TRACK_EXPORT_IS_INHERITED = 1006;
    static final int V5_ADD_SOFTOBJECTPATH_LIST = 1008;
    static final int V5_SCRIPT_SERIALIZATION_OFFSET = 1010;
    static final int V5_METADATA_SERIALIZATION_OFFSET = 1014;
    static final int V5_VERSE_CELLS = 1015;
    static final int V5_PACKAGE_SAVED_HASH = 1016;
    static final int V5_IMPORT_TYPE_HIERARCHIES = 1018;

    static final long PKG_FILTER_EDITOR_ONLY = 0x80000000L;
    static final long PKG_UNVERSIONED_PROPERTIES = 0x00002000L;

    public byte[] data;
    public int pos;

    public long tag;
    public int legacyFileVersion;
    public int fileVersionUE4;
    public int fileVersionUE5;
    public int objectVersion;
    public boolean unversioned;
    public boolean hasUnversionedProps;
    public long packageFlags;
    public String folderName = "";
    public int nameCount, nameOffset, exportCount, exportOffset, importCount, importOffset;
    // for rebuilding: where each absolute offset field sits in the header, and the name map extent
    public int nameMapEnd = 0;
    public final List<Integer> nameHashes = new ArrayList<>();
    public final List<Boolean> nameWide = new ArrayList<>();   // entry stored as UTF-16
    public int posExportOffset, posImportOffset, posDepends, posSoftRefs, posSearchable, posThumb;

    public final List<String> names = new ArrayList<>();
    public final List<Integer> nameOffsets = new ArrayList<>();  // byte offset of the length field
    public final List<Integer> nameSizes = new ArrayList<>();    // serialized FString size (4 + bytes)

    public static class Imp {
        public String classPackage = "", className = "", objectName = "";
        public int outerIndex;
        public String toString() { return objectName + "  (" + className + ")"; }
    }

    public static class Exp {
        public int classIndex, superIndex, outerIndex;
        public String objectName = "";
        public long serialSize, serialOffset;
        public int serialOffsetPos; public boolean serialOffset64;
        public List<Prop> props = new ArrayList<>();
        public String propsError = null;
        public String toString() { return objectName + "  [class " + classIndex + "]"; }
    }

    /** One property (and its nested children for structs / arrays). */
    public static class Prop {
        public String name = "";
        public String type = "";
        public int size, arrayIndex;
        public String structType, innerType, enumType, keyType, valueType;
        public long valueStart;      // absolute offset of the value bytes
        public int valueSize;        // == size for non-bool
        public String value = "";    // display string
        public String editKind = null; // int,float,bool,byte,name,object,str  (null = read-only)
        public int editSize = 0;
        public List<Prop> children = new ArrayList<>();
        public String toString() { return name + " : " + type + " = " + value; }
    }

    public final List<Imp> imports = new ArrayList<>();
    public final List<Exp> exports = new ArrayList<>();

    public String error = null;
    public final List<String> sectionErrors = new ArrayList<>();

    public static UEParser parse(byte[] d) { return parse(d, true); }

    /** Parse a split asset: the export/property data lives in the .uexp, addressed by
     *  offsets that continue past the end of the .uasset. We concatenate the two. */
    public static UEParser parse(byte[] uasset, byte[] uexp) {
        if (uexp == null || uexp.length == 0) return parse(uasset, true);
        byte[] d = new byte[uasset.length + uexp.length];
        System.arraycopy(uasset, 0, d, 0, uasset.length);
        System.arraycopy(uexp, 0, d, uasset.length, uexp.length);
        return parse(d, true);
    }

    public static UEParser parse(byte[] d, boolean withProps) {
        UEParser p = new UEParser();
        p.data = d;
        try {
            p.readHeader();
        } catch (Exception e) {
            p.error = e.getClass().getSimpleName() + ": " + e.getMessage();
            return p;
        }
        try { p.readNames(); } catch (Exception e) { p.sectionErrors.add("names: " + e.getMessage()); }
        try { p.readImports(); } catch (Exception e) { p.sectionErrors.add("imports: " + e.getMessage()); }
        try { p.readExports(); } catch (Exception e) { p.sectionErrors.add("exports: " + e.getMessage()); }
        if (withProps) {
            try { p.readAllProps(); } catch (Exception e) { p.sectionErrors.add("properties: " + e.getMessage()); }
        }
        return p;
    }

    private void need(int n) {
        if (pos < 0 || pos + n > data.length)
            throw new RuntimeException("unexpected end of file at offset " + pos
                    + " (need " + n + ", file is " + data.length + " bytes)");
    }

    // ---- primitive readers ----
    private int i32() {
        need(4);
        int v = (data[pos] & 0xff) | ((data[pos + 1] & 0xff) << 8)
              | ((data[pos + 2] & 0xff) << 16) | ((data[pos + 3] & 0xff) << 24);
        pos += 4; return v;
    }
    private int i32at(long o) {
        int i = (int) o;
        if (i < 0 || i + 4 > data.length) throw new RuntimeException("read past end at " + i);
        return (data[i] & 0xff) | ((data[i + 1] & 0xff) << 8)
             | ((data[i + 2] & 0xff) << 16) | ((data[i + 3] & 0xff) << 24);
    }
    private long u32() { return i32() & 0xffffffffL; }
    private long i64() { long lo = u32(); long hi = u32(); return (hi << 32) | lo; }
    private void skip(int n) { pos += n; }

    private String fstring() {
        int len = i32();
        if (len == 0) return "";
        if (len > 0) {
            need(len);
            byte[] b = new byte[len];
            System.arraycopy(data, pos, b, 0, len);
            pos += len;
            int n = len; while (n > 0 && b[n - 1] == 0) n--;
            return new String(b, 0, n, StandardCharsets.UTF_8);
        } else {
            int len2 = -len * 2;
            need(len2);
            byte[] b = new byte[len2];
            System.arraycopy(data, pos, b, 0, len2);
            pos += len2;
            int n = len2; while (n >= 2 && b[n - 1] == 0 && b[n - 2] == 0) n -= 2;
            return new String(b, 0, n, StandardCharsets.UTF_16LE);
        }
    }

    private String nameAt(int idx) {
        return (idx >= 0 && idx < names.size()) ? names.get(idx) : "?(" + idx + ")";
    }

    private String fname() {
        int idx = i32(); int num = i32();
        String s = nameAt(idx);
        return num > 0 ? (s + "_" + (num - 1)) : s;
    }
    private String fnameAt(long o) {
        int idx = i32at(o); int num = i32at(o + 4);
        String s = nameAt(idx);
        return num > 0 ? (s + "_" + (num - 1)) : s;
    }

    // ---- header ----
    private void readHeader() {
        pos = 0;
        tag = u32();
        if (tag != UASSET_MAGIC) throw new RuntimeException("not a standard .uasset (signature 0x"
                + Long.toHexString(tag) + ")");
        legacyFileVersion = i32();
        if (legacyFileVersion != -4) i32();
        fileVersionUE4 = i32();
        unversioned = fileVersionUE4 <= 0;
        if (legacyFileVersion <= -8) fileVersionUE5 = i32();
        i32();
        if (fileVersionUE5 >= V5_PACKAGE_SAVED_HASH) { skip(20); i32(); }
        if (legacyFileVersion <= -2) {
            if (legacyFileVersion > -3) throw new RuntimeException("unsupported custom-version format");
            int n = i32();
            for (int i = 0; i < n; i++) { skip(16); i32(); if (legacyFileVersion > -6) fstring(); }
        }
        if (fileVersionUE5 < V5_PACKAGE_SAVED_HASH) i32();
        folderName = fstring();
        packageFlags = u32();
        boolean feo = (packageFlags & PKG_FILTER_EDITOR_ONLY) != 0;
        hasUnversionedProps = (packageFlags & PKG_UNVERSIONED_PROPERTIES) != 0;
        nameCount = i32(); nameOffset = i32();

        int afterNames = pos;
        if (!unversioned) {
            objectVersion = fileVersionUE4;
            readHeaderRest(feo);
        } else {
            objectVersion = guessObjectVersion(afterNames, feo);
            pos = afterNames;
            readHeaderRest(feo);
        }
    }

    private void readHeaderRest(boolean feo) {
        if (fileVersionUE5 >= V5_ADD_SOFTOBJECTPATH_LIST) { i32(); i32(); }
        if (!feo && objectVersion >= V_LOCALIZATION_ID) fstring();
        if (objectVersion >= V_SERIALIZE_TEXT_IN_PACKAGES) { i32(); i32(); }
        exportCount = i32();
        posExportOffset = pos; exportOffset = i32();
        importCount = i32();
        posImportOffset = pos; importOffset = i32();
        if (fileVersionUE5 >= V5_VERSE_CELLS) { i32(); i32(); i32(); i32(); }
        if (fileVersionUE5 >= V5_METADATA_SERIALIZATION_OFFSET) i32();
        posDepends = pos; i32();
        if (objectVersion >= V_ADD_STRING_ASSET_REFS) { i32(); posSoftRefs = pos; i32(); }
        if (objectVersion >= V_ADDED_SEARCHABLE_NAMES) { posSearchable = pos; i32(); }
        posThumb = pos; i32();
        if (fileVersionUE5 >= V5_IMPORT_TYPE_HIERARCHIES) { i32(); i32(); }
        if (fileVersionUE5 < V5_PACKAGE_SAVED_HASH) skip(16);
        if (!feo) {
            skip(16);
            if (objectVersion >= V_ADDED_PACKAGE_OWNER && objectVersion < V_NON_OUTER_PACKAGE_IMPORT) skip(16);
        }
    }

    // unversioned assets do not store the object version; try candidates and keep the
    // one whose name map parses cleanly.
    private int guessObjectVersion(int afterNames, boolean feo) {
        int[] cands = {522, 523, 521, 520, 519, 518, 517, 516, 515, 514, 513, 512, 511, 510, 509, 508,
                       507, 506, 505, 504, 503, 502, 501, 500, 498, 496, 494, 492, 490, 488, 486, 484,
                       482, 480, 470, 460, 450, 440, 430, 420, 410, 400, 390, 384, 380, 370, 360, 350, 340, 330, 320, 300};
        for (int c : cands) {
            objectVersion = c;
            pos = afterNames;
            try {
                readHeaderRest(feo);
                if (validateNameMap()) return c;
            } catch (Exception e) { }
        }
        objectVersion = 522;
        pos = afterNames;
        return 522;
    }

    private boolean validateNameMap() {
        if (nameCount <= 0 || nameCount > 2000000) return false;
        if (nameOffset <= 0 || nameOffset >= data.length) return false;
        int save = pos;
        boolean ok = true;
        try {
            pos = nameOffset;
            boolean hashes = objectVersion >= V_NAME_HASHES_SERIALIZED;
            for (int i = 0; i < nameCount; i++) {
                String s = fstring();
                if (hashes) skip(4);
                if (s == null || s.length() == 0) { ok = false; break; }
                for (int k = 0; k < s.length(); k++) {
                    if (s.charAt(k) < 32) { ok = false; break; }
                }
                if (!ok) break;
            }
        } catch (Exception e) { ok = false; }
        pos = save;
        return ok;
    }

    private void readNames() {
        pos = nameOffset;
        boolean hashes = objectVersion >= V_NAME_HASHES_SERIALIZED;
        for (int i = 0; i < nameCount; i++) {
            int start = pos;
            String s = fstring();
            int strSize = pos - start;
            int hash = 0;
            if (hashes) hash = i32();
            boolean wide = (strSize - 4) != (s.getBytes(java.nio.charset.StandardCharsets.UTF_8).length + 1);
            names.add(s);
            nameOffsets.add(start);
            nameSizes.add(strSize);
            nameHashes.add(hash);
            nameWide.add(Boolean.valueOf(wide));
        }
        nameMapEnd = pos;
    }

    // ---- rebuild: used when a Name Map entry changes length ----

    private static final int[] CRC_TABLE = buildCrcTable();

    private static int[] buildCrcTable() {
        int[] t = new int[256];
        for (int i = 0; i < 256; i++) {
            int c = i << 24;
            for (int k = 0; k < 8; k++)
                c = ((c & 0x80000000) != 0) ? ((c << 1) ^ 0x04C11DB7) : (c << 1);
            t[i] = c;
        }
        return t;
    }

    /** Strihash_DEPRECATED - the case-insensitive half of the name-table hash. */
    public static int strihash(String text) {
        int hash = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c >= 'a' && c <= 'z') c = (char) (c - 32);
            byte[] raw = String.valueOf(c).getBytes(java.nio.charset.StandardCharsets.UTF_8);
            for (int k = 0; k < raw.length; k++)
                hash = ((hash >>> 8) & 0x00FFFFFF) ^ CRC_TABLE[(hash ^ raw[k]) & 0xFF];
        }
        return hash;
    }

    private static void writeI32(java.io.ByteArrayOutputStream o, int v) {
        o.write(v & 0xFF); o.write((v >> 8) & 0xFF); o.write((v >> 16) & 0xFF); o.write((v >>> 24) & 0xFF);
    }

    /** Add delta to an absolute offset. Header fields stay put; anything after the
     *  name map moved by delta, so it is written at its new position. */
    private void shiftOffset(byte[] out, int at, int delta) {
        if (at <= 0 || at + 4 > data.length) return;
        int v = (data[at] & 0xFF) | ((data[at + 1] & 0xFF) << 8) | ((data[at + 2] & 0xFF) << 16) | ((data[at + 3] & 0xFF) << 24);
        if (v == 0 || v < nameMapEnd) return;
        int nv = v + delta;
        int w = at < nameMapEnd ? at : at + delta;
        if (w <= 0 || w + 4 > out.length) return;
        out[w] = (byte) nv; out[w + 1] = (byte) (nv >> 8); out[w + 2] = (byte) (nv >> 16); out[w + 3] = (byte) (nv >>> 24);
    }

    /**
     * Rebuild the whole (concatenated) asset with a new Name Map. Names may change length:
     * every absolute offset pointing past the name map is shifted by the difference.
     */
    public byte[] rebuildUasset(List<String> newNames) {
        if (newNames.size() != names.size()) throw new RuntimeException("name count mismatch");
        if (nameMapEnd <= nameOffset) throw new RuntimeException("name map extent unknown");
        java.io.ByteArrayOutputStream nm = new java.io.ByteArrayOutputStream();
        boolean hashes = objectVersion >= V_NAME_HASHES_SERIALIZED;
        for (int i = 0; i < newNames.size(); i++) {
            String s = newNames.get(i);
            if (s == null || s.length() == 0) s = names.get(i);
            boolean wide = i < nameWide.size() && nameWide.get(i).booleanValue();
            if (wide) {
                byte[] b = s.getBytes(java.nio.charset.StandardCharsets.UTF_16LE);
                writeI32(nm, -(s.length() + 1));
                nm.write(b, 0, b.length);
                nm.write(0); nm.write(0);
            } else {
                byte[] b = s.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                writeI32(nm, b.length + 1);
                nm.write(b, 0, b.length);
                nm.write(0);
            }
            if (hashes) {
                int old = i < nameHashes.size() ? nameHashes.get(i) : 0;
                int h = s.equals(names.get(i)) ? old : ((strihash(s) & 0xFFFF) | (old & 0xFFFF0000));
                writeI32(nm, h);
            }
        }
        byte[] map = nm.toByteArray();
        int delta = map.length - (nameMapEnd - nameOffset);
        byte[] out = new byte[data.length + delta];
        System.arraycopy(data, 0, out, 0, nameOffset);
        System.arraycopy(map, 0, out, nameOffset, map.length);
        System.arraycopy(data, nameMapEnd, out, nameOffset + map.length, data.length - nameMapEnd);
        shiftOffset(out, posExportOffset, delta);
        shiftOffset(out, posImportOffset, delta);
        shiftOffset(out, posDepends, delta);
        shiftOffset(out, posSoftRefs, delta);
        shiftOffset(out, posSearchable, delta);
        shiftOffset(out, posThumb, delta);
        for (int i = 0; i < exports.size(); i++) {
            Exp e = exports.get(i);
            if (e.serialOffsetPos > 0) shiftOffset(out, e.serialOffsetPos, delta);
        }
        return out;
    }

    private void readImports() {
        pos = importOffset;
        boolean feo = (packageFlags & PKG_FILTER_EDITOR_ONLY) != 0;
        for (int i = 0; i < importCount; i++) {
            Imp im = new Imp();
            im.classPackage = fname();
            im.className = fname();
            im.outerIndex = i32();
            im.objectName = fname();
            if (objectVersion >= V_NON_OUTER_PACKAGE_IMPORT && !feo) fname();
            if (fileVersionUE5 >= V5_OPTIONAL_RESOURCES) i32();
            imports.add(im);
        }
    }

    private void readExports() {
        pos = exportOffset;
        for (int i = 0; i < exportCount; i++) {
            Exp ex = new Exp();
            ex.classIndex = i32();
            ex.superIndex = i32();
            if (objectVersion >= V_TEMPLATE_INDEX) i32();
            ex.outerIndex = i32();
            ex.objectName = fname();
            u32();
            if (objectVersion < V_64BIT_EXPORTMAP) { ex.serialSize = i32(); ex.serialOffsetPos = pos; ex.serialOffset = i32(); }
            else { ex.serialSize = i64(); ex.serialOffsetPos = pos; ex.serialOffset64 = true; ex.serialOffset = i64(); }
            i32(); i32(); i32();
            if (fileVersionUE5 < V5_REMOVE_EXPORT_PKG_GUID) skip(16);
            if (fileVersionUE5 >= V5_TRACK_EXPORT_IS_INHERITED) i32();
            u32();
            if (objectVersion >= V_LOAD_FOR_EDITOR_GAME) i32();
            if (objectVersion >= V_COOKED_ASSETS_IN_EDITOR) i32();
            if (fileVersionUE5 >= V5_OPTIONAL_RESOURCES) i32();
            if (objectVersion >= V_PRELOAD_DEPENDENCIES) { i32(); i32(); i32(); i32(); i32(); }
            if (fileVersionUE5 >= V5_SCRIPT_SERIALIZATION_OFFSET) { i64(); i64(); }
            exports.add(ex);
        }
    }

    // ---- property data (versioned assets only) ----
    private void readAllProps() {
        if (hasUnversionedProps) return; // needs .usmap mappings
        if (fileVersionUE5 >= 1011 /*PROPERTY_TAG_COMPLETE_TYPE_NAME ~ UE5.1*/) return;
        for (Exp ex : exports) {
            try {
                List<Prop> ps = readProps((int) ex.serialOffset, (int) (ex.serialOffset + ex.serialSize), 0);
                // sanity: a valid property list starts with a real name, not a bogus index
                if (!ps.isEmpty() && ps.get(0).name.startsWith("?(")) {
                    ex.propsError = "not a property export";
                } else {
                    ex.props = ps;
                }
            } catch (Exception e) {
                ex.propsError = e.getClass().getSimpleName();
            }
        }
    }

    private int lastPropsEnd = 0;

    private void decodeElement(Prop el) {
        String t = el.type;
        if ("IntProperty".equals(t)) { el.value = Integer.toString(i32at(el.valueStart)); el.editKind = "int"; el.editSize = 4; }
        else if ("FloatProperty".equals(t)) { el.value = fmtFloat(Float.intBitsToFloat(i32at(el.valueStart))); el.editKind = "float"; el.editSize = 4; }
        else if ("NameProperty".equals(t)) el.value = fnameAt(el.valueStart);
        else if ("StrProperty".equals(t)) el.value = strAt(el.valueStart);
        else if ("BoolProperty".equals(t)) { el.value = Integer.toString(data[(int) el.valueStart] & 0xff); el.editKind = "byte"; el.editSize = 1; }
        else if ("ObjectProperty".equals(t)) { int idx = i32at(el.valueStart); el.value = idx + (idx < 0 ? "  (import " + (-idx) + ")" : "  (export " + idx + ")"); el.editKind = "int"; el.editSize = 4; }
        else el.value = "(" + t + ")";
    }

    static boolean isNativeStruct(String s) {
        switch (s) {
            case "Guid": case "Vector": case "Vector2D": case "Vector4": case "Vector2f":
            case "Rotator": case "Quat": case "LinearColor": case "Color": case "IntPoint":
            case "IntVector": case "IntVector4": case "Transform": case "Box": case "Box2D":
            case "SoftObjectPath": case "SoftClassPath": case "Timespan": case "DateTime":
            case "FloatRange": case "FrameNumber": case "FrameRate": case "Vector_NetQuantize":
            case "Vector_NetQuantize10": case "Vector_NetQuantize100": case "Vector_NetQuantizeNormal":
                return true;
            default: return false;
        }
    }

    private String decodeNative(long v, String type, int size) {
        switch (type) {
            case "Guid": return guidAt(v);
            case "Vector": case "Rotator": case "IntVector":
                return f(v) + ", " + f(v + 4) + ", " + f(v + 8);
            case "Vector2D": case "Vector2f": case "IntPoint":
                return f(v) + ", " + f(v + 4);
            case "Vector4": case "Quat":
                return f(v) + ", " + f(v + 4) + ", " + f(v + 8) + ", " + f(v + 12);
            case "LinearColor":
                return "R=" + f(v) + " G=" + f(v + 4) + " B=" + f(v + 8) + " A=" + f(v + 12);
            case "Color":
                return "R=" + (data[(int) v + 2] & 0xff) + " G=" + (data[(int) v + 1] & 0xff) + " B=" + (data[(int) v] & 0xff) + " A=" + (data[(int) v + 3] & 0xff);
            default:
                return "(native " + type + ")";
        }
    }

    private String f(long o) { return fmtFloat(Float.intBitsToFloat(i32at(o))); }

    private String guidAt(long v) {
        int a = i32at(v), b = i32at(v + 4) & 0xffff, c = i32at(v + 4) >>> 16 & 0xffff;
        StringBuilder s = new StringBuilder();
        s.append(String.format("%08X-%04X-%04X-", a, b, c));
        for (int i = 8; i < 16; i++) { s.append(String.format("%02X", data[(int) v + i] & 0xff)); if (i == 9) s.append('-'); }
        return s.toString();
    }

    private List<Prop> readProps(int start, int end, int depth) {
        List<Prop> out = new ArrayList<>();
        lastPropsEnd = start;
        if (depth > 24) return out;
        int save = pos;
        pos = start;
        while (pos + 8 <= end) {
            Prop p = new Prop();
            p.name = fname();
            if (p.name.equals("None")) { lastPropsEnd = pos; break; }
            p.type = fname();
            p.size = i32();
            p.arrayIndex = i32();
            if (p.type.equals("BoolProperty")) {
                int b = data[pos] & 0xff; pos++;
                p.value = (b != 0) ? "true" : "false";
                p.editKind = "bool"; p.valueStart = pos - 1; p.editSize = 1;
                readPropGuid();
                p.valueSize = 0;
            } else {
                if (p.type.equals("StructProperty")) { p.structType = fname(); if (objectVersion >= V_STRUCT_GUID_IN_TAG) skip(16); }
                else if (p.type.equals("ArrayProperty")) p.innerType = fname();
                else if (p.type.equals("SetProperty")) p.innerType = fname();
                else if (p.type.equals("ByteProperty")) p.enumType = fname();
                else if (p.type.equals("EnumProperty")) p.enumType = fname();
                else if (p.type.equals("MapProperty")) { p.keyType = fname(); p.valueType = fname(); }
                readPropGuid();
                p.valueStart = pos;
                p.valueSize = p.size;
                int vend = pos + p.size;
                try { decode(p, depth); } catch (Exception e) { p.value = "(binary)"; }
                pos = vend;
            }
            out.add(p);
        }
        pos = save;
        return out;
    }

    private void readPropGuid() {
        if (objectVersion >= V_PROPERTY_GUID_IN_TAG) {
            int has = data[pos] & 0xff; pos++;
            if (has != 0) skip(16);
        }
    }

    private void decode(Prop p, int depth) {
        long v = p.valueStart;
        String t = p.type;
        if (t.equals("IntProperty")) {
            int iv = i32at(v); p.value = Integer.toString(iv); p.editKind = "int"; p.editSize = 4;
        } else if (t.equals("Int64Property")) {
            long lo = i32at(v) & 0xffffffffL, hi = i32at(v + 4) & 0xffffffffL;
            p.value = Long.toString((hi << 32) | lo);
        } else if (t.equals("FloatProperty")) {
            p.value = fmtFloat(Float.intBitsToFloat(i32at(v)));
            p.editKind = "float"; p.editSize = 4;
        } else if (t.equals("DoubleProperty")) {
            long lo = i32at(v) & 0xffffffffL, hi = i32at(v + 4) & 0xffffffffL;
            p.value = Double.toString(Double.longBitsToDouble((hi << 32) | lo));
        } else if (t.equals("BoolProperty")) {
            /* already decoded */
        } else if (t.equals("StrProperty")) {
            p.value = strAt(v); p.editKind = "str"; p.editSize = p.size;
        } else if (t.equals("NameProperty")) {
            p.value = fnameAt(v); p.editKind = "name"; p.editSize = 4;
        } else if (t.equals("ObjectProperty") || t.equals("InterfaceProperty")) {
            int idx = i32at(v);
            p.value = idx + (idx < 0 ? "  (import " + (-idx) + ")" : "  (export " + idx + ")");
            p.editKind = "int"; p.editSize = 4;
        } else if (t.equals("ByteProperty")) {
            if (p.enumType == null || p.enumType.equals("None")) {
                p.value = Integer.toString(data[(int) v] & 0xff);
                p.editKind = "byte"; p.editSize = 1;
            } else {
                p.value = fnameAt(v);
            }
        } else if (t.equals("EnumProperty")) {
            p.value = fnameAt(v);
        } else if (t.equals("StructProperty")) {
            if (p.structType != null && isNativeStruct(p.structType)) {
                p.value = decodeNative(v, p.structType, p.size);
            } else {
                p.children = readProps((int) v, (int) (v + p.size), depth + 1);
            }
        } else if (t.equals("ArrayProperty")) {
            int count = i32at(v);
            p.value = count + " elements";
            if (count > 0 && p.size > 4) {
                int es = (int) v + 4;
                int vend = (int) v + p.size;
                if ("StructProperty".equals(p.innerType)) {
                    // struct elements may be variable size -> parse sequentially, each ending in "None"
                    int cursor = es;
                    for (int i = 0; i < count && i < 500 && cursor < vend; i++) {
                        Prop el = new Prop();
                        el.name = "[" + i + "]";
                        el.type = "StructProperty";
                        el.valueStart = cursor;
                        try {
                            el.children = readProps(cursor, vend, depth + 1);
                            cursor = lastPropsEnd;
                        } catch (Exception ignore) { cursor = vend; }
                        if (!el.children.isEmpty() && el.children.get(0).name.startsWith("?(")) el.children.clear();
                        p.children.add(el);
                    }
                } else {
                    int elemSize = (p.size - 4) / count;
                    for (int i = 0; i < count && i < 500; i++) {
                        Prop el = new Prop();
                        el.name = "[" + i + "]";
                        el.type = p.innerType == null ? "?" : p.innerType;
                        el.valueStart = es + (long) i * elemSize;
                        el.valueSize = elemSize;
                        decodeElement(el);
                        p.children.add(el);
                    }
                }
            }
        } else if (t.equals("SetProperty")) {
            int count = i32at(v + 4);
            p.value = count + " elements";
            if (count > 0 && p.size > 8) {
                int es = (int) v + 8;
                int elemSize = (p.size - 8) / count;
                for (int i = 0; i < count && i < 500; i++) {
                    Prop el = new Prop();
                    el.name = "[" + i + "]";
                    el.type = p.innerType == null ? "?" : p.innerType;
                    el.valueStart = es + (long) i * elemSize;
                    el.valueSize = elemSize;
                    decodeElement(el);
                    p.children.add(el);
                }
            }
        } else if (t.equals("MapProperty")) {
            int count = i32at(v + 4);
            p.value = count + " entries";
            int ks = fixedSize(p.keyType), vs = fixedSize(p.valueType);
            if (count > 0 && p.size > 8 && ks > 0 && vs > 0) {
                int es = (int) v + 8;
                int entrySize = (p.size - 8) / count;
                for (int i = 0; i < count && i < 500; i++) {
                    Prop en = new Prop();
                    en.name = "[" + i + "]";
                    en.type = "entry";
                    en.valueStart = es + (long) i * entrySize;
                    Prop k = new Prop(); k.name = "key"; k.type = p.keyType; k.valueStart = en.valueStart;
                    decodeElement(k);
                    Prop val = new Prop(); val.name = "value"; val.type = p.valueType; val.valueStart = en.valueStart + ks;
                    decodeElement(val);
                    en.children.add(k); en.children.add(val);
                    p.children.add(en);
                }
            }
        } else if (t.equals("DelegateProperty")) {
            int obj = i32at(v + 8);
            p.value = fnameAt(v) + (obj != 0 ? "  (obj " + obj + ")" : "");
        } else if (t.equals("MulticastDelegateProperty") || t.equals("MulticastInlineDelegateProperty")) {
            int n = i32at(v);
            p.value = n + " delegates";
            int es = (int) v + 4;
            for (int i = 0; i < n && i < 200; i++) {
                Prop el = new Prop();
                el.name = "[" + i + "]";
                el.type = "Delegate";
                int o = es + i * 12;
                el.valueStart = o;
                el.value = fnameAt(o) + "  (obj " + i32at(o + 8) + ")";
                p.children.add(el);
            }
        } else if (t.equals("TextProperty")) {
            p.value = "(text)";
        } else {
            p.value = "(binary, " + p.size + " bytes)";
        }
    }

    static int fixedSize(String t) {
        if (t == null) return -1;
        if (t.equals("NameProperty")) return 8;
        if (t.equals("ObjectProperty") || t.equals("InterfaceProperty") || t.equals("IntProperty")
                || t.equals("UInt32Property") || t.equals("FloatProperty")) return 4;
        if (t.equals("Int64Property") || t.equals("UInt64Property") || t.equals("DoubleProperty")) return 8;
        if (t.equals("ByteProperty") || t.equals("Int8Property") || t.equals("BoolProperty")) return 1;
        if (t.equals("Int16Property") || t.equals("UInt16Property")) return 2;
        return -1;
    }

    private String strAt(long v) {
        int len = i32at(v);
        int p2 = (int) v + 4;
        if (len == 0) return "";
        if (len > 0) {
            int n = len; while (n > 0 && data[p2 + n - 1] == 0) n--;
            return new String(data, p2, n, StandardCharsets.UTF_8);
        } else {
            int l2 = -len * 2;
            int n = l2; while (n >= 2 && data[p2 + n - 1] == 0 && data[p2 + n - 2] == 0) n -= 2;
            return new String(data, p2, n, StandardCharsets.UTF_16LE);
        }
    }

    private static String fmtFloat(float f) {
        if (f == Math.floor(f) && !Float.isInfinite(f) && Math.abs(f) < 1e9f)
            return Integer.toString((int) f) + ".0";
        return Float.toString(f);
    }
}
