#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
StreetFlow - Generador headless de modelos humanos 3D realistas (Hombre y Mujer)
con las 6 prendas streetwear del catálogo usando Blender 5.1 + MPFB2 (MakeHuman CC0).

Salida:
  public/models/model_male.glb
  public/models/model_female.glb
  tools/_3d_build/previews/*.png

Ejecutar:
  "C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe" --background --python tools\\build_human_models.py
"""

import math
import os
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Quaternion, Vector

from bl_ext.user_default.mpfb.services.assetservice import AssetService
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

PROJECT_ROOT = Path(__file__).resolve().parent.parent
OUT_MODELS = PROJECT_ROOT / "public" / "models"
PREVIEWS_DIR = PROJECT_ROOT / "tools" / "_3d_build" / "previews"


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def find_asset(subdir: str, folder_name: str, ext: str):
    """Ubica un archivo .mhclo / .mhmat dentro de MPFB2 user_data o mpfb_data."""
    for root in (LocationService.get_user_data(), LocationService.get_mpfb_data()):
        if not root:
            continue
        base = Path(root) / subdir / folder_name
        if base.exists():
            matches = sorted(base.glob(f"*{ext}"))
            if matches:
                return str(matches[0])
    # Fallback via AssetService
    getter = AssetService.list_mhclo_assets if ext == ".mhclo" else AssetService.list_mhmat_assets
    for p in getter(subdir):
        if p.parent.name == folder_name or p.stem == folder_name:
            return str(p)
    raise FileNotFoundError(f"Asset no encontrado: {subdir}/{folder_name} (*{ext})")


def make_simple_pbr_mat(name: str, base_color=(1, 1, 1, 1), roughness=0.88, metallic=0.0, alpha=1.0):
    if name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[name], do_unlink=True)
    mat = bpy.data.materials.new(name=name)
    mat.use_fake_user = True
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25 if metallic < 0.2 else 0.5
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    if alpha < 1.0:
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    return mat


def find_first_image_node(mat):
    if not mat or not mat.use_nodes:
        return None
    best = None
    for n in mat.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image is not None:
            iname = (n.image.name + " " + (n.image.filepath or "")).lower()
            if any(k in iname for k in ("norm", "bump", "rough", "disp", "sss", "spec")):
                continue
            best = n.image
            if any(k in iname for k in ("diff", "color", "albedo", "base", "skin")):
                return n.image
    return best


def simplify_textured_material(obj, mat_name: str, roughness=0.58, metallic=0.0, tint=None, alpha_clip=False, double_sided=False):
    """Convierte materiales complejos de MPFB2 en un Principled BSDF limpio compatible con glTF 2.0."""
    img = None
    for m in obj.data.materials:
        cand = find_first_image_node(m)
        if cand is not None:
            img = cand
            break

    if img is not None:
        try:
            if not img.packed_file:
                img.pack()
        except Exception:
            pass
        # Limitar resolución a 1024px para mantener GLB compacto
        w, h = img.size[0], img.size[1]
        if w > 1024 or h > 1024:
            scale = 1024.0 / max(w, h)
            try:
                img.scale(max(64, int(w * scale)), max(64, int(h * scale)))
            except Exception:
                pass

    mat = make_simple_pbr_mat(mat_name, base_color=tint or (1, 1, 1, 1), roughness=roughness, metallic=metallic)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    if img is not None:
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = img
        if tint is not None:
            mix = mat.node_tree.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 0.85
            mix.inputs[7].default_value = tint  # B input
            mat.node_tree.links.new(tex.outputs["Color"], mix.inputs[6])  # A input
            mat.node_tree.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
        else:
            mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_clip:
            mat.node_tree.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
            if hasattr(mat, "blend_method"):
                mat.blend_method = "CLIP"
            if hasattr(mat, "alpha_threshold"):
                mat.alpha_threshold = 0.35
    mat.use_backface_culling = not double_sided
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return mat


def remove_body_masks(basemesh):
    """Quita solo los Mask de ropa (mantiene 'Hide helpers' para ocultar la geometría auxiliar)."""
    for mod in list(basemesh.modifiers):
        if mod.type == "MASK" and mod.name != "Hide helpers":
            basemesh.modifiers.remove(mod)


def set_smooth(obj):
    if obj.type != "MESH":
        return
    polys = obj.data.polygons
    if len(polys) > 0:
        polys.foreach_set("use_smooth", [True] * len(polys))
    obj.data.update()


def add_displace_and_smooth(obj, displace_strength=0.005, smooth_factor=0.35, smooth_iters=2):
    if displace_strength != 0.0:
        d = obj.modifiers.new("StreetDisp", "DISPLACE")
        d.strength = displace_strength
        d.mid_level = 0.0
    if smooth_iters > 0:
        s = obj.modifiers.new("StreetSmooth", "SMOOTH")
        s.factor = smooth_factor
        s.iterations = smooth_iters


def assign_material(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def duplicate_obj(src, new_name):
    dup = src.copy()
    dup.data = src.data.copy()
    dup.name = new_name
    dup.data.name = new_name
    bpy.context.scene.collection.objects.link(dup)
    return dup


def convert_to_baked_mesh(obj):
    """Aplica modificadores (incluido Armature posado) convirtiendo a malla estática."""
    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(deps)
    mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=deps)
    old_data = obj.data
    mat_world = obj.matrix_world.copy()
    obj.modifiers.clear()
    obj.parent = None
    obj.data = mesh
    obj.matrix_world = mat_world
    if old_data and old_data.users == 0:
        bpy.data.meshes.remove(old_data)
    set_smooth(obj)
    return obj


def rotate_bone_world(rig, bone_name: str, axis_world: Vector, angle_deg: float):
    pb = rig.pose.bones.get(bone_name)
    if pb is None:
        return
    pb.rotation_mode = "QUATERNION"
    q_world = Quaternion(axis_world.normalized(), math.radians(angle_deg))
    # Convertir matriz del pose bone a mundo, aplicar rotación en su cabeza, volver a local
    rig_mw = rig.matrix_world
    pb_world = rig_mw @ pb.matrix
    rot_mat = q_world.to_matrix().to_4x4()
    new_world = rot_mat @ pb_world.to_3x3().to_4x4()
    new_world.translation = pb_world.translation
    pb.matrix = rig_mw.inverted() @ new_world
    bpy.context.view_layer.update()


def rotate_bone_world_pure(rig, bone_name: str, axis_world: Vector, angle_deg: float):
    """Aplica SOLO rotación (sin alterar traslación ni escala) usando rotation_quaternion local."""
    pb = rig.pose.bones.get(bone_name)
    if pb is None:
        return
    pb.rotation_mode = "QUATERNION"
    q_world = Quaternion(axis_world.normalized(), math.radians(angle_deg))
    # Transformar la rotación desde espacio mundo/armature a espacio local de reposo del hueso
    rest_mat = (rig.matrix_world.to_3x3() @ pb.bone.matrix_local.to_3x3()).normalized()
    parent_rot = Matrix.Identity(3)
    if pb.parent is not None:
        # Considerar rotación acumulada actual del padre
        parent_rot = (rig.matrix_world.to_3x3() @ pb.parent.matrix.to_3x3()).normalized()
    # Convertir a espacio del hueso usando la matriz actual del pose bone
    cur_m = (rig.matrix_world.to_3x3() @ pb.matrix.to_3x3()).normalized()
    q_local = (cur_m.inverted() @ q_world.to_matrix() @ cur_m).to_quaternion()
    pb.rotation_quaternion = pb.rotation_quaternion @ q_local
    bpy.context.view_layer.update()


def aim_bone_world_pure(rig, bone_name: str, target_dir_world: Vector):
    """Alinea head->tail en espacio mundo aplicando SOLO rotation_quaternion (cero stretching)."""
    pb = rig.pose.bones.get(bone_name)
    if pb is None:
        return
    pb.rotation_mode = "QUATERNION"
    bpy.context.view_layer.update()
    rig_mw = rig.matrix_world
    cur_dir = ((rig_mw @ pb.tail) - (rig_mw @ pb.head)).normalized()
    tgt_dir = target_dir_world.normalized()
    if cur_dir.length < 1e-6 or tgt_dir.length < 1e-6:
        return
    q_delta = cur_dir.rotation_difference(tgt_dir)
    cur_m = (rig_mw.to_3x3() @ pb.matrix.to_3x3()).normalized()
    q_local = (cur_m.inverted() @ q_delta.to_matrix() @ cur_m).to_quaternion()
    pb.rotation_quaternion = pb.rotation_quaternion @ q_local
    bpy.context.view_layer.update()


def apply_street_pose(rig):
    """Pose urbana relajada (brazos bajos a los costados con holgura, leve flexión de codos, contrapposto suave)."""
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    bpy.context.view_layer.update()
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)

    # Brazos bajados naturalmente a los costados (+X = izq del personaje, -Y = frente)
    aim_bone_world_pure(rig, "upperarm_l", Vector((0.30, -0.02, -0.95)))
    aim_bone_world_pure(rig, "upperarm_r", Vector((-0.30, -0.02, -0.95)))

    aim_bone_world_pure(rig, "lowerarm_l", Vector((0.20, -0.22, -0.95)))
    aim_bone_world_pure(rig, "lowerarm_r", Vector((-0.20, -0.22, -0.95)))

    aim_bone_world_pure(rig, "hand_l", Vector((0.10, -0.24, -0.96)))
    aim_bone_world_pure(rig, "hand_r", Vector((-0.10, -0.24, -0.96)))

    # Contrapposto sutil
    rotate_bone_world_pure(rig, "spine_01", Vector((0, 0, 1)), 2.5)
    rotate_bone_world_pure(rig, "spine_03", Vector((0, 0, 1)), 1.5)
    rotate_bone_world_pure(rig, "neck_01", Vector((0, 0, 1)), -1.5)
    rotate_bone_world_pure(rig, "head", Vector((0, 0, 1)), -2.5)

    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    for bn in ("upperarm_l", "lowerarm_l", "hand_l"):
        pb = rig.pose.bones.get(bn)
        if pb:
            l = ((rig.matrix_world @ pb.tail) - (rig.matrix_world @ pb.head)).length
            print(f"  POSE {bn}: len={l:.3f} head=({pb.head.x:.2f},{pb.head.y:.2f},{pb.head.z:.2f}) tail=({pb.tail.x:.2f},{pb.tail.y:.2f},{pb.tail.z:.2f})")


def world_bbox(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))


def raycast_front_y(obj, x: float, z: float, y_start=-2.0):
    """Lanza un rayo desde el frente (-Y) hacia +Y y retorna (hit_pos, hit_normal) o None."""
    inv = obj.matrix_world.inverted()
    orig = inv @ Vector((x, y_start, z))
    dire = (inv.to_3x3() @ Vector((0, 1, 0))).normalized()
    ok, loc, norm, _idx = obj.ray_cast(orig, dire)
    if not ok:
        return None
    wloc = obj.matrix_world @ loc
    wnorm = (obj.matrix_world.to_3x3() @ norm).normalized()
    return wloc, wnorm


def torso_center_z_bounds(obj, cx: float, samples=48):
    """Escanea la línea central frontal (x=cx) para obtener (z_min, z_max) reales del torso sin mangas."""
    bmin, bmax = world_bbox(obj)
    hits = []
    for i in range(samples + 1):
        z = bmin.z + (bmax.z - bmin.z) * (i / samples)
        hit = raycast_front_y(obj, cx, z)
        if hit is not None:
            hits.append(z)
    if len(hits) >= 2:
        return min(hits), max(hits)
    return bmin.z, bmax.z


def add_hoodie_details(base_crewneck, mat_top, mat_cord, name_prefix="hoodie", split_pocket=False):
    """Construye capucha 3D estilizada caída atrás del cuello, bolsillo canguro y cordones."""
    parts = [base_crewneck]
    bmin, bmax = world_bbox(base_crewneck)
    cx = (bmin.x + bmax.x) * 0.5
    tz_min, tz_max = torso_center_z_bounds(base_crewneck, cx)
    h = tz_max - tz_min
    neck_z = tz_max - h * 0.02

    # Medir frente y espalda del cuello/pecho superior
    front_hit = raycast_front_y(base_crewneck, cx, neck_z - 0.07)
    back_hit = None
    inv = base_crewneck.matrix_world.inverted()
    ok, loc, _n, _i = base_crewneck.ray_cast(inv @ Vector((cx, 2.0, neck_z - 0.08)), (inv.to_3x3() @ Vector((0, -1, 0))).normalized())
    if ok:
        back_hit = base_crewneck.matrix_world @ loc
    front_y = front_hit[0].y if front_hit else bmin.y + 0.09
    back_y = back_hit.y if back_hit else bmax.y - 0.04

    # Capucha caída atrás de los hombros (silueta limpia, sin efecto donut)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=1.0)
    to_del = []
    for v in bm.verts:
        if v.co.y < -0.32 or v.co.z > 0.75:
            to_del.append(v)
        else:
            v.co.x *= 0.135
            v.co.y *= 0.145
            v.co.z *= 0.095
            if v.co.y > 0:
                v.co.z -= v.co.y * 0.42
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    hood_mesh = bpy.data.meshes.new(f"{name_prefix}_hood")
    bm.to_mesh(hood_mesh)
    bm.free()
    hood = bpy.data.objects.new(f"{name_prefix}_hood", hood_mesh)
    hood.location = Vector((cx, back_y + 0.025, neck_z - 0.035))
    bpy.context.scene.collection.objects.link(hood)
    sol = hood.modifiers.new("Sol", "SOLIDIFY")
    sol.thickness = 0.012
    sol.offset = 0.0
    sub = hood.modifiers.new("Sub", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    assign_material(hood, mat_top)
    convert_to_baked_mesh(hood)
    parts.append(hood)

    # Bolsillo canguro frontal (dividido si es campera con cierre)
    pkt_z_top = tz_min + h * 0.34
    pkt_z_bot = tz_min + h * 0.06
    ranges = [(-0.125, -0.020), (0.020, 0.125)] if split_pocket else [(-0.125, 0.125)]
    for ri, (x0, x1) in enumerate(ranges):
        nx, nz = (5 if split_pocket else 10), 6
        bm = bmesh.new()
        verts = []
        for iz in range(nz + 1):
            tv = iz / nz
            z = pkt_z_bot + (pkt_z_top - pkt_z_bot) * tv
            taper = 1.0 - 0.18 * tv if not split_pocket else 1.0
            row = []
            for ix in range(nx + 1):
                tu = ix / nx
                if not split_pocket:
                    x = cx + (tu * 2.0 - 1.0) * 0.135 * taper
                else:
                    outer = x0 if x0 < 0 else x1
                    inner = x1 if x0 < 0 else x0
                    x = cx + inner + (outer - inner) * tu * taper
                hit = raycast_front_y(base_crewneck, x, z)
                pos = (hit[0] + hit[1] * 0.009) if hit else Vector((x, front_y - 0.008, z))
                row.append(bm.verts.new(pos))
            verts.append(row)
        for iz in range(nz):
            for ix in range(nx):
                bm.faces.new((verts[iz][ix], verts[iz][ix + 1], verts[iz + 1][ix + 1], verts[iz + 1][ix]))
        pkt_mesh = bpy.data.meshes.new(f"{name_prefix}_pocket_{ri}")
        bm.to_mesh(pkt_mesh)
        bm.free()
        pkt = bpy.data.objects.new(f"{name_prefix}_pocket_{ri}", pkt_mesh)
        bpy.context.scene.collection.objects.link(pkt)
        psol = pkt.modifiers.new("Sol", "SOLIDIFY")
        psol.thickness = 0.011
        psol.offset = 0.0
        assign_material(pkt, mat_top)
        convert_to_baked_mesh(pkt)
        parts.append(pkt)

    # 2 cordones finos y cortos (arriba de la estampa)
    for side in (-1, 1):
        pts = []
        for i in range(5):
            t = i / 4.0
            x = cx + side * (0.044 + t * 0.003)
            z = neck_z - 0.022 - t * 0.072
            hit = raycast_front_y(base_crewneck, x, z)
            y = (hit[0].y - 0.010) if hit else (front_y - 0.012)
            pts.append(Vector((x, y, z)))
        cdata = bpy.data.curves.new(f"{name_prefix}_cord_{side}", "CURVE")
        cdata.dimensions = "3D"
        cdata.bevel_depth = 0.0030
        cdata.bevel_resolution = 4
        sp = cdata.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        for i, p in enumerate(pts):
            sp.points[i].co = (p.x, p.y, p.z, 1.0)
        cobj = bpy.data.objects.new(f"{name_prefix}_cord_{side}", cdata)
        bpy.context.scene.collection.objects.link(cobj)
        bpy.ops.object.select_all(action="DESELECT")
        cobj.select_set(True)
        bpy.context.view_layer.objects.active = cobj
        bpy.ops.object.convert(target="MESH")
        cobj = bpy.context.active_object
        assign_material(cobj, mat_cord)
        set_smooth(cobj)
        parts.append(cobj)

    return parts


def add_zipper(base_obj, mat_metal, name="zipper"):
    bmin, bmax = world_bbox(base_obj)
    cx = (bmin.x + bmax.x) * 0.5
    tz_min, tz_max = torso_center_z_bounds(base_obj, cx)
    h = tz_max - tz_min
    z_bot = tz_min + h * 0.015
    z_top = tz_max - h * 0.015
    steps = 18
    bm = bmesh.new()
    rings = []
    for i in range(steps + 1):
        t = i / steps
        z = z_bot + (z_top - z_bot) * t
        hit = raycast_front_y(base_obj, cx, z)
        y = (hit[0].y - 0.008) if hit else (bmin.y - 0.005)
        hw = 0.0075
        hd = 0.005
        v0 = bm.verts.new((cx - hw, y - hd, z))
        v1 = bm.verts.new((cx + hw, y - hd, z))
        v2 = bm.verts.new((cx + hw, y + hd, z))
        v3 = bm.verts.new((cx - hw, y + hd, z))
        rings.append((v0, v1, v2, v3))
    for i in range(steps):
        a, b = rings[i], rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((a[k], a[kn], b[kn], b[k]))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    assign_material(obj, mat_metal)
    return obj


def join_objects(objs, final_name: str):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    res = bpy.context.active_object
    res.name = final_name
    res.data.name = final_name
    return res


def trim_pants_to_shorts(pants_obj):
    """Recorta el pantalón con un plano horizontal limpio justo arriba de la rodilla."""
    bmin, bmax = world_bbox(pants_obj)
    cut_z = bmin.z + (bmax.z - bmin.z) * 0.44
    mw = pants_obj.matrix_world
    inv = mw.inverted()
    bm = bmesh.new()
    bm.from_mesh(pants_obj.data)
    plane_co = inv @ Vector((0, 0, cut_z))
    plane_no = (inv.to_3x3() @ Vector((0, 0, 1))).normalized()
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(
        bm,
        geom=geom,
        plane_co=plane_co,
        plane_no=plane_no,
        clear_inner=True,
        clear_outer=False,
    )
    bm.to_mesh(pants_obj.data)
    bm.free()
    pants_obj.data.update()
    set_smooth(pants_obj)
    return pants_obj


def create_waist_cords(pants_obj, mat_cord, name="waist_cords"):
    bmin, bmax = world_bbox(pants_obj)
    cx = (bmin.x + bmax.x) * 0.5
    top_z = bmax.z - 0.035
    parts = []
    for side in (-1, 1):
        pts = []
        for i in range(5):
            t = i / 4.0
            x = cx + side * (0.018 + t * 0.015)
            z = top_z - t * 0.11
            hit = raycast_front_y(pants_obj, x, z)
            y = (hit[0].y - 0.008) if hit else (bmin.y - 0.01)
            pts.append(Vector((x, y, z)))
        cdata = bpy.data.curves.new(f"{name}_{side}", "CURVE")
        cdata.dimensions = "3D"
        cdata.bevel_depth = 0.0045
        cdata.bevel_resolution = 4
        sp = cdata.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        for i, p in enumerate(pts):
            sp.points[i].co = (p.x, p.y, p.z, 1.0)
        cobj = bpy.data.objects.new(f"{name}_{side}", cdata)
        bpy.context.scene.collection.objects.link(cobj)
        bpy.ops.object.select_all(action="DESELECT")
        cobj.select_set(True)
        bpy.context.view_layer.objects.active = cobj
        bpy.ops.object.convert(target="MESH")
        cobj = bpy.context.active_object
        assign_material(cobj, mat_cord)
        set_smooth(cobj)
        parts.append(cobj)
    return parts


def create_print_patch(target_obj, patch_name: str, cx: float, cz: float, width: float, height: float, mat):
    """
    Crea una grilla curva 12x12 proyectada sobre el frente (-Y -> +Y) de la prenda
    con offset hacia afuera de la normal (cero z-fighting) y UVs exactos [0..1, 0..1].
    """
    nx, nz = 12, 12
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    verts = []
    # Muestrear fallback y del centro
    center_hit = raycast_front_y(target_obj, cx, cz)
    fallback_y = (center_hit[0].y - 0.005) if center_hit else (world_bbox(target_obj)[0].y - 0.005)

    for iz in range(nz + 1):
        tv = iz / nz
        z = cz - height * 0.5 + height * tv
        row = []
        for ix in range(nx + 1):
            tu = ix / nx
            x = cx - width * 0.5 + width * tu
            hit = raycast_front_y(target_obj, x, z)
            if hit is not None:
                pos = hit[0] + hit[1] * 0.0055
            else:
                pos = Vector((x, fallback_y, z))
            row.append(bm.verts.new(pos))
        verts.append(row)

    for iz in range(nz):
        for ix in range(nx):
            v0 = verts[iz][ix]
            v1 = verts[iz][ix + 1]
            v2 = verts[iz + 1][ix + 1]
            v3 = verts[iz + 1][ix]
            f = bm.faces.new((v0, v1, v2, v3))
            f.smooth = True
            uvs = [
                (ix / nx, iz / nz),
                ((ix + 1) / nx, iz / nz),
                ((ix + 1) / nx, (iz + 1) / nz),
                (ix / nx, (iz + 1) / nz),
            ]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv

    mesh = bpy.data.meshes.new(patch_name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(patch_name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    assign_material(obj, mat)
    return obj


def build_gender(gender: str):
    print(f"\n==============================\nConstruyendo modelo: {gender}\n==============================")
    clear_scene()
    is_male = gender == "male"

    macro = {
        "gender": 1.0 if is_male else 0.0,
        "age": 0.44 if is_male else 0.42,
        "muscle": 0.58 if is_male else 0.46,
        "weight": 0.48 if is_male else 0.45,
        "height": 0.62 if is_male else 0.52,
        "proportions": 0.55 if is_male else 0.52,
        "cupsize": 0.5,
        "firmness": 0.6,
        "race": {"asian": 0.05, "caucasian": 0.90, "african": 0.05},
    }
    basemesh = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=False,
        extra_vertex_groups=True,
        feet_on_ground=False,
        scale=0.1,
        macro_detail_dict=macro,
    )
    basemesh.name = "body"

    # Piel realista CC0
    skin_folder = "young_caucasian_male2" if is_male else "young_caucasian_female2"
    skin_mhmat = find_asset("skins", skin_folder, ".mhmat")
    HumanService.set_character_skin(skin_mhmat, basemesh, skin_type="MAKESKIN", material_instances=False)

    # Rig game_engine
    rig = HumanService.add_builtin_rig(basemesh, "game_engine", import_weights=True)

    # Rasgos faciales y zapatillas CC0
    eyes = HumanService.add_mhclo_asset(find_asset("eyes", "low-poly", ".mhclo"), basemesh, asset_type="Eyes", subdiv_levels=0, material_type="MAKESKIN")
    eyes.name = "eyes"
    eyebrows = HumanService.add_mhclo_asset(find_asset("eyebrows", "eyebrow002" if is_male else "eyebrow004", ".mhclo"), basemesh, asset_type="Eyebrows", subdiv_levels=0, material_type="MAKESKIN")
    eyebrows.name = "eyebrows"
    eyelashes = HumanService.add_mhclo_asset(find_asset("eyelashes", "eyelashes01" if is_male else "eyelashes02", ".mhclo"), basemesh, asset_type="Eyelashes", subdiv_levels=0, material_type="MAKESKIN")
    eyelashes.name = "eyelashes"
    hair = HumanService.add_mhclo_asset(find_asset("hair", "short02" if is_male else "bob02", ".mhclo"), basemesh, asset_type="Hair", subdiv_levels=0, material_type="MAKESKIN")
    hair.name = "hair"
    shoes = HumanService.add_mhclo_asset(find_asset("clothes", "shoes05", ".mhclo"), basemesh, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    shoes.name = "shoes"

    # Prendas CC0 base (cargadas sobre rig en A-pose)
    tee_asset = find_asset("clothes", "toigo_basic_tucked_t-shirt", ".mhclo")
    sweater_asset = find_asset("clothes", "toigo_fisherman_sweater", ".mhclo")
    pants_asset = find_asset("clothes", "toigo_wool_pants", ".mhclo")

    garment_tshirt = HumanService.add_mhclo_asset(tee_asset, basemesh, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    garment_tshirt.name = "garment_tshirt"
    add_displace_and_smooth(garment_tshirt, displace_strength=0.006, smooth_factor=0.35, smooth_iters=2)

    garment_crewneck = HumanService.add_mhclo_asset(sweater_asset, basemesh, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    garment_crewneck.name = "garment_crewneck"
    add_displace_and_smooth(garment_crewneck, displace_strength=0.012, smooth_factor=0.4, smooth_iters=3)

    garment_jogger = HumanService.add_mhclo_asset(pants_asset, basemesh, asset_type="Clothes", subdiv_levels=0, material_type="MAKESKIN")
    garment_jogger.name = "garment_jogger"
    add_displace_and_smooth(garment_jogger, displace_strength=0.006, smooth_factor=0.4, smooth_iters=3)

    # Quitar máscaras del cuerpo para poder cambiar ropa en vivo en Three.js
    remove_body_masks(basemesh)

    # Aplicar pose urbana relajada
    apply_street_pose(rig)

    # Hornear pose a todos los meshes
    body_parts = [basemesh, eyes, eyebrows, eyelashes, hair, shoes]
    garment_base_objs = [garment_tshirt, garment_crewneck, garment_jogger]
    for obj in body_parts + garment_base_objs:
        convert_to_baked_mesh(obj)

    # Borrar rig ya horneado
    bpy.data.objects.remove(rig, do_unlink=True)

    # Simplificar materiales de cuerpo/pelo/zapatillas para glTF 2.0
    simplify_textured_material(basemesh, f"mat_skin_{gender}", roughness=0.58, metallic=0.0)
    simplify_textured_material(eyes, f"mat_eyes_{gender}", roughness=0.12, metallic=0.0)
    simplify_textured_material(eyebrows, f"mat_brows_{gender}", roughness=0.75, alpha_clip=True, double_sided=True)
    simplify_textured_material(eyelashes, f"mat_lashes_{gender}", roughness=0.65, alpha_clip=True, double_sided=True)
    simplify_textured_material(hair, f"mat_hair_{gender}", roughness=0.52, tint=(0.18, 0.12, 0.08, 1.0), alpha_clip=True, double_sided=True)
    if "alpha_threshold" in dir(hair.data.materials[0]):
        hair.data.materials[0].alpha_threshold = 0.15
    simplify_textured_material(shoes, f"mat_shoes_{gender}", roughness=0.52, metallic=0.02)

    # Materiales compartidos de ropa (neutros blancos para teñir dinámicamente en Three.js)
    mat_top = make_simple_pbr_mat("mat_top", base_color=(1, 1, 1, 1), roughness=0.88, metallic=0.0)
    mat_bottom = make_simple_pbr_mat("mat_bottom", base_color=(1, 1, 1, 1), roughness=0.88, metallic=0.0)
    mat_cord = make_simple_pbr_mat("mat_cord", base_color=(0.86, 0.86, 0.83, 1), roughness=0.82, metallic=0.0)
    mat_metal = make_simple_pbr_mat("mat_metal", base_color=(0.72, 0.75, 0.80, 1), roughness=0.28, metallic=0.88)

    # Asignar materiales tintables lisos a prendas base
    assign_material(garment_tshirt, mat_top)
    assign_material(garment_crewneck, mat_top)
    assign_material(garment_jogger, mat_bottom)

    # Derivar Hoodie y ZipHoodie a partir del buzo posado
    hoodie_copy = duplicate_obj(garment_crewneck, "garment_hoodie_base")
    hoodie_parts = add_hoodie_details(hoodie_copy, mat_top, mat_cord, name_prefix="hoodie")
    garment_hoodie = join_objects(hoodie_parts, "garment_hoodie")

    zip_copy = duplicate_obj(garment_crewneck, "garment_zip_base")
    zip_parts = add_hoodie_details(zip_copy, mat_top, mat_cord, name_prefix="ziphoodie", split_pocket=True)
    zip_parts.append(add_zipper(zip_copy, mat_metal, name="zipper_strip"))
    garment_ziphoodie = join_objects(zip_parts, "garment_ziphoodie")

    # Derivar Shorts recortando un duplicado del Jogger + cordones en cintura
    shorts_base = duplicate_obj(garment_jogger, "garment_shorts_base")
    trim_pants_to_shorts(shorts_base)
    shorts_parts = [shorts_base] + create_waist_cords(shorts_base, mat_cord, name="short_cord")
    garment_shorts = join_objects(shorts_parts, "garment_shorts")

    # Agregar cordones al Jogger
    jogger_parts = [garment_jogger] + create_waist_cords(garment_jogger, mat_cord, name="jogger_cord")
    garment_jogger = join_objects(jogger_parts, "garment_jogger")

    all_garments = [garment_tshirt, garment_crewneck, garment_hoodie, garment_ziphoodie, garment_jogger, garment_shorts]
    all_objs = body_parts + all_garments

    # Apoyar exactamente en Z = 0 y centrar X / Y
    bmin_all, bmax_all = world_bbox(basemesh)
    shoe_min, _ = world_bbox(shoes)
    z_shift = -min(bmin_all.z, shoe_min.z)
    x_shift = -(bmin_all.x + bmax_all.x) * 0.5
    y_shift = -(bmin_all.y + bmax_all.y) * 0.5
    shift = Vector((x_shift, y_shift, z_shift))
    for o in all_objs:
        o.location += shift
    bpy.context.view_layer.update()

    # Crear los 6 parches curvos de estampa (usando torso_center_z_bounds para ignorar mangas largas)
    t_min, t_max = world_bbox(garment_tshirt)
    c_min, c_max = world_bbox(garment_crewneck)
    j_min, j_max = world_bbox(garment_jogger)
    s_min, s_max = world_bbox(garment_shorts)
    tcx = (t_min.x + t_max.x) * 0.5
    ttz_min, ttz_max = torso_center_z_bounds(garment_tshirt, tcx)
    th = ttz_max - ttz_min
    ccx = (c_min.x + c_max.x) * 0.5
    ctz_min, ctz_max = torso_center_z_bounds(garment_crewneck, ccx)
    ch = ctz_max - ctz_min
    jh = j_max.z - j_min.z
    sh = s_max.z - s_min.z
    print(f"  TORSO BOUNDS tshirt=({ttz_min:.2f},{ttz_max:.2f}) crewneck=({ctz_min:.2f},{ctz_max:.2f}) jogger=({j_min.z:.2f},{j_max.z:.2f}) shorts=({s_min.z:.2f},{s_max.z:.2f})")

    patches = [
        create_print_patch(garment_tshirt, "print_tshirt", tcx, ttz_min + th * 0.64, 0.21, 0.21, make_simple_pbr_mat("mat_print_tshirt", (1, 1, 1, 0), alpha=0.0)),
        create_print_patch(garment_crewneck, "print_crewneck", ccx, ctz_min + ch * 0.64, 0.21, 0.21, make_simple_pbr_mat("mat_print_crewneck", (1, 1, 1, 0), alpha=0.0)),
        create_print_patch(garment_hoodie, "print_hoodie", ccx, ctz_min + ch * 0.57, 0.20, 0.20, make_simple_pbr_mat("mat_print_hoodie", (1, 1, 1, 0), alpha=0.0)),
        create_print_patch(garment_ziphoodie, "print_ziphoodie", ccx + 0.088, ctz_min + ch * 0.68, 0.085, 0.085, make_simple_pbr_mat("mat_print_ziphoodie", (1, 1, 1, 0), alpha=0.0)),
        create_print_patch(garment_jogger, "print_jogger", 0.095, j_min.z + jh * 0.78, 0.09, 0.09, make_simple_pbr_mat("mat_print_jogger", (1, 1, 1, 0), alpha=0.0)),
        create_print_patch(garment_shorts, "print_shorts", 0.115, s_min.z + sh * 0.30, 0.085, 0.085, make_simple_pbr_mat("mat_print_shorts", (1, 1, 1, 0), alpha=0.0)),
    ]

    # Renderizar previews rápidos para verificación visual antes de tocar Three.js
    render_previews(gender, body_parts, {
        "tshirt": garment_tshirt,
        "crewneck": garment_crewneck,
        "hoodie": garment_hoodie,
        "ziphoodie": garment_ziphoodie,
        "jogger": garment_jogger,
        "shorts": garment_shorts,
    }, patches, mat_top, mat_bottom)

    # Restaurar materiales neutros blancos antes de exportar GLB
    mat_top.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (1, 1, 1, 1)
    mat_bottom.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (1, 1, 1, 1)
    for o in all_objs + patches:
        o.hide_viewport = False
        o.hide_render = False

    # Exportar GLB
    OUT_MODELS.mkdir(parents=True, exist_ok=True)
    out_glb = OUT_MODELS / f"model_{gender}.glb"
    bpy.ops.object.select_all(action="DESELECT")
    for o in all_objs + patches:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=80,
    )
    size_mb = out_glb.stat().st_size / (1024 * 1024)
    print(f"EXPORTADO {out_glb} ({size_mb:.2f} MB)")


def render_previews(gender, body_parts, garments, patches, mat_top, mat_bottom):
    PREVIEWS_DIR.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 560
    scene.render.resolution_y = 760
    scene.render.image_settings.file_format = "PNG"
    scene.eevee.taa_render_samples = 16

    # Fondo oscuro estilo estudio StreetFlow
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.04, 0.04, 0.055, 1.0)
        bg.inputs["Strength"].default_value = 0.7

    # Luces de estudio (key + rim lime + rim pink)
    lights = []
    for name, loc, energy, color in [
        ("Key", (2.2, -2.8, 2.6), 240, (1.0, 0.99, 0.96)),
        ("Fill", (-2.4, -2.2, 1.6), 95, (0.88, 0.93, 1.0)),
        ("RimLime", (-2.0, 2.0, 1.8), 160, (0.78, 1.0, 0.0)),
        ("RimPink", (2.0, 1.8, 1.2), 110, (1.0, 0.24, 0.50)),
    ]:
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = 1.6
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = Vector(loc)
        lobj.rotation_euler = (Vector((0, 0, 1.0)) - lobj.location).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lobj)
        lights.append((lobj, ldata))

    # Cámara frontal cuerpo entero
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 45
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = Vector((0.35, -3.65, 0.98))
    direction = Vector((0, 0, 0.90)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    combos = [
        (f"{gender}_hoodie.png", ["hoodie", "jogger"], (0.04, 0.04, 0.05, 1), (0.09, 0.09, 0.11, 1)),
        (f"{gender}_tshirt_shorts.png", ["tshirt", "shorts"], (0.68, 0.68, 0.68, 1), (0.05, 0.05, 0.06, 1)),
    ]
    if gender == "male":
        combos.append(("male_ziphoodie_jogger.png", ["ziphoodie", "jogger"], (0.66, 0.66, 0.68, 1), (0.05, 0.05, 0.06, 1)))

    # Proyectar estampa demo Tommy en el hoodie para verificar posición y proporción
    sample_print = PROJECT_ROOT / "public" / "img" / "designs" / "d001-negro-print.webp"
    hoodie_patch = next((p for p in patches if p.name == "print_hoodie"), None)
    orig_patch_mat = None
    if hoodie_patch and sample_print.exists():
        orig_patch_mat = hoodie_patch.data.materials[0]
        pmat = make_simple_pbr_mat("mat_preview_print", (1, 1, 1, 1), roughness=0.85, alpha=1.0)
        bsdf = next(n for n in pmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        tex = pmat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(sample_print))
        tex.extension = "CLIP"
        pmat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        pmat.node_tree.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        hoodie_patch.data.materials.clear()
        hoodie_patch.data.materials.append(pmat)

    for p in patches:
        p.hide_render = True
    for fname, active_keys, top_col, bot_col in combos:
        mat_top.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = top_col
        mat_bottom.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = bot_col
        for k, g in garments.items():
            g.hide_render = k not in active_keys
        if hoodie_patch:
            hoodie_patch.hide_render = "hoodie" not in active_keys
        scene.render.filepath = str(PREVIEWS_DIR / fname)
        bpy.ops.render.render(write_still=True)
        print(f"PREVIEW {fname}")

    if hoodie_patch and orig_patch_mat:
        hoodie_patch.data.materials.clear()
        hoodie_patch.data.materials.append(orig_patch_mat)

    for lobj, ldata in lights:
        bpy.data.objects.remove(lobj, do_unlink=True)
        bpy.data.lights.remove(ldata, do_unlink=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.cameras.remove(cam_data, do_unlink=True)
    scene.world = None
    bpy.data.worlds.remove(world, do_unlink=True)


def main():
    build_gender("male")
    build_gender("female")
    print("\nLISTO: model_male.glb y model_female.glb generados.")


if __name__ == "__main__":
    main()
