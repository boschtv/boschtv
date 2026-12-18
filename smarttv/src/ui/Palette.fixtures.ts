// Generated on 2026-12-18 (scratch script, see PORTING.md "Colours from pictures"). Do not edit by hand.
//
// For three pictures: how often each colour is in the picture after Palette has made it small, and the
// page colour the Android app (2.31.0, Android TV 14 emulator) shows for it. A colour is written as five
// bits each of red, green and blue in one number, in base 36, then a dot and how many pixels have it.
// The pictures are TMDB's 300 x 169 backdrops (JPEG), decoded as Android and Chrome both decode them.

export interface PaletteFixture {
  title: string
  /** The colour of the page behind the big picture on Google TV. */
  android: string
  /** `colour.count` pairs, base 36. */
  histogram: string
}

export const PICTURES: PaletteFixture[] = [
  {
    title: "Sintel",
    android: '#1b1d1d',
    histogram:
      '0.2i 1.1 w.6 y.1 sg.4j sh.7 si.1 tc.1s td.h te.2 u9.4 ua.2 1kw.2d 1kx.2 1ls.45 1lt.1d 1lu.1 1mo.9 1mp.1j 1mq.x 1mr.2 1nl.2 1nm.b 1nn.5 ' +
      '1oj.2 2dc.r 2dd.1 2e8.2m 2e9.v 2ea.3 2f4.y 2f5.2v 2f6.1b 2f8.1 2g0.1 2g1.18 2g2.2k 2g3.13 2g4.2 2gy.3 2gz.z 2h0.9 2hw.3 35s.4 35t.1 36o.17 36p.9 37k.37 ' +
      '37l.4e 37m.w 37n.2 38g.5 38h.44 38i.3o 38j.q 39d.7 39e.t 39f.1u 39g.11 3ac.11 3ad.6 3ae.1 3b8.1 3b9.7 3ba.1 3c6.1 3y8.2 3z4.e 3z5.3 400.1t 401.2y 402.4 ' +
      '40w.e 40x.7q 40y.1g 40z.j 410.2 41t.j 41u.18 41v.y 41w.i 42q.4 42r.u 42s.18 42t.i 43o.4 43p.t 43q.9 44l.1 44m.f 44n.3 45i.2 45j.3 4qo.1 4rk.b 4rl.1 ' +
      '4sg.20 4sh.23 4si.3 4tc.o 4td.5x 4te.r 4tf.3 4u8.1 4u9.25 4ua.2h 4ub.10 4uc.j 4v6.8 4v7.j 4v8.l 4v9.d 4w1.1 4w3.5 4w4.g 4w5.y 4w6.d 4w7.1 4x1.5 4x2.x ' +
      '4x3.d 4x4.1 4xy.2 4xz.l 4y0.7 4yv.6 4yw.6 4yx.3 4zt.1 5k0.8 5k1.1 5kw.1z 5kx.r 5ls.1b 5lt.54 5lu.r 5lv.2 5mo.3 5mp.22 5mq.1t 5mr.k 5ms.4 5nl.3 5nm.u ' +
      '5nn.p 5no.r 5np.k 5nq.1 5oh.1 5oi.1 5oj.3 5ok.a 5ol.k 5om.n 5pf.1 5pg.5 5ph.e 5pi.q 5pj.c 5pk.1 5qd.1 5qe.2 5qf.h 5qg.b 5qh.3 5rb.2 5rc.10 5rd.g ' +
      '5re.2 5s8.1 5s9.f 5sa.7 5t5.1 5t6.3 5t7.3 6cg.1 6dc.w 6dd.n 6e8.o 6e9.2y 6ea.d 6f4.8 6f5.2p 6f6.20 6f7.f 6f8.1 6g1.7 6g2.1c 6g3.u 6g4.b 6g5.3 6g6.1 ' +
      '6gx.1 6gy.b 6gz.s 6h0.u 6h1.o 6h2.d 6h3.1 6hu.2 6hv.8 6hw.5 6hx.l 6hy.j 6hz.f 6ip.2 6ir.1 6is.1 6it.7 6iu.6 6iv.s 6iw.8 6ix.1 6jq.5 6jr.5 6js.c ' +
      '6jt.3 6ju.1 6kk.1 6kl.1 6ko.1 6kp.l 6kq.b 6kr.1 6ll.2 6lm.l 6ln.b 6mi.1 6mj.9 6mk.3 75s.i 75t.9 76o.k 76p.2o 76q.e 77k.4 77l.4q 77m.2q 77n.a 78h.e ' +
      '78i.1m 78j.w 78k.e 78l.2 79e.5 79f.h 79g.g 79h.9 79i.2 7aa.4 7ab.9 7ac.4 7ad.n 7ae.7 7af.8 7b6.1 7b7.6 7b8.3 7b9.3 7ba.e 7bb.a 7bc.6 7bd.1 7c3.2 ' +
      '7c4.4 7c5.3 7c6.3 7c7.f 7c8.q 7c9.6 7ca.1 7d0.1 7d1.2 7d2.4 7d3.5 7d4.3 7d5.q 7d6.d 7d7.2 7dy.1 7e0.1 7e1.3 7e2.o 7e3.a 7e4.2 7ez.a 7f0.b 7f1.1 ' +
      '7fw.5 7fx.6 7gt.1 7y8.3 7z4.3 7z5.15 7z6.e 800.6 801.3h 802.2h 803.4 80w.1 80x.14 80y.53 80z.p 810.5 81u.k 81v.p 81w.y 81x.c 81y.3 82r.8 82s.f 82t.f ' +
      '82u.a 83m.2 83n.a 83o.1 83p.7 83q.i 83r.8 83s.5 83t.2 84i.1 84j.5 84k.6 84l.3 84m.a 84n.e 84o.l 84p.2 85g.2 85h.4 85i.5 85j.a 85k.c 85l.z 85m.5 ' +
      '85n.2 86b.1 86d.3 86e.b 86f.8 86g.8 86h.5 86i.11 86j.f 87a.2 87b.6 87c.9 87d.3 87e.1 87f.n 87g.p 87h.4 889.2 88a.1 88b.1 88c.a 88d.a 88e.2 899.2 ' +
      '89a.8 89b.1 8qo.1 8rk.2 8rl.4 8rm.4 8sg.3 8sh.h 8si.q 8sj.5 8tc.1 8td.f 8te.3u 8tf.i 8tg.2 8u9.4 8ua.2g 8ub.2b 8uc.p 8ud.7 8ue.1 8v6.2 8v7.9 8v8.i ' +
      '8v9.i 8va.h 8w3.5 8w4.3 8w5.a 8w6.d 8w7.3 8w8.2 8wz.7 8x0.e 8x1.3 8x2.7 8x3.f 8x4.7 8x5.2 8xv.5 8xw.d 8xx.3 8xy.1 8xz.4 8y0.6 8y1.9 8y2.1 8y3.1 ' +
      '8ys.3 8yt.8 8yu.6 8yv.4 8yw.7 8yx.c 8yy.t 8yz.c 8zq.5 8zr.8 8zs.4 8zt.6 8zu.2 8zv.n 8zw.14 8zx.1 90p.6 90q.3 90s.t 90t.r 90u.1 91p.8 91q.b 91r.2 ' +
      '92n.4 93k.1 9k0.1 9k1.2 9kw.2 9kx.b 9ky.6 9kz.2 9lt.e 9lu.j 9lv.j 9mp.1 9mq.1c 9mr.o 9ms.6 9mt.2 9nm.7 9nn.k 9no.k 9np.m 9nq.4 9ok.b 9ol.c 9om.f ' +
      '9on.9 9pf.1 9pg.5 9ph.2 9pi.8 9pj.8 9pk.5 9pl.1 9qc.2 9qd.2 9qe.3 9qf.6 9qg.5 9qh.5 9qi.2 9qj.1 9r7.1 9r8.1 9r9.5 9ra.1 9rb.7 9rc.7 9rd.9 9re.3 ' +
      '9rf.7 9rg.1 9s4.2 9s5.1 9s6.3 9s7.2 9s8.2 9s9.3 9sa.7 9sb.a 9sc.6 9t0.1 9t2.1 9t3.1 9t5.3 9t6.2 9t7.1 9t8.e 9t9.n 9ta.4 9u2.3 9u3.6 9u5.m 9u6.10 ' +
      '9u7.2 9v2.3 9v3.7 9v4.4 9v5.1 9w0.1 add.3 ade.3 ae9.5 aea.5 aeb.d af5.4 af6.6 af7.k af8.6 af9.1 ag1.1 ag3.e ag4.l ag5.e ag6.3 agz.4 ah0.9 ah1.j ' +
      'ah2.e ah3.5 ahv.2 ahx.4 ahy.b ahz.7 ai0.4 ais.3 ait.1 aiu.3 aiv.8 aiw.4 aix.4 ajq.2 ajr.3 ajs.8 ajt.5 aju.5 ajv.4 akl.1 akm.1 akn.1 ako.2 akp.4 ' +
      'akq.6 akr.6 aks.7 akt.2 aln.1 alo.d alp.4 aml.7 amm.n ani.a anj.l ank.9 aog.9 aoh.4 ape.3 b5s.1 b5t.2 b5u.1 b6o.1 b6p.6 b6q.3 b6r.1 b7l.5 b7m.h ' +
      'b7n.4 b7o.4 b8h.2 b8i.2 b8j.3 b8k.f b8l.7 b9f.5 b9g.c b9h.f b9i.4 b9j.2 bac.2 bad.9 bae.j baf.g bag.6 bah.1 bba.4 bbb.c bbc.b bbd.4 bbe.1 bc6.1 ' +
      'bc7.6 bc8.8 bc9.4 bca.1 bd4.3 bd5.5 bd6.8 bd7.4 bd8.2 bdx.2 bdz.1 be0.1 be1.1 be2.6 be3.6 be4.6 be5.3 be6.2 bez.2 bf0.1 bf1.7 bf2.2 bfy.4 bfz.7 ' +
      'bg0.5 bgw.i bgx.c bhs.1 bht.2 bhu.2 bir.1 by8.1 bz5.1 bz6.3 c01.1 c02.7 c03.9 c04.1 c0y.2 c0z.8 c10.7 c11.1 c1u.2 c1v.3 c1w.5 c1x.9 c1y.4 c1z.1 ' +
      'c2r.3 c2s.6 c2t.g c2u.f c2v.7 c2w.1 c3p.1 c3q.c c3r.a c3s.6 c3t.2 c4n.f c4o.g c4p.3 c4q.1 c5k.1 c5l.c c5m.7 c5n.3 c5o.1 c6g.3 c6h.7 c6i.4 c6j.3 ' +
      'c6k.3 c6l.2 c6m.1 c7e.2 c7f.5 c7g.3 c7h.5 c7i.6 c7j.1 c85.1 c86.1 c8c.2 c8d.1 c8e.5 c8f.3 c9b.4 c9c.6 c9d.4 ca8.2 ca9.8 caa.3 cb6.1 cb7.2 cc3.1 ' +
      'cc4.1 csh.1 csi.7 csj.2 ctd.3 cte.6 ctf.4 ctg.2 cub.1 cuc.6 cud.7 cue.4 cv7.1 cv9.4 cva.8 cvb.2 cw4.3 cw5.a cw6.9 cw7.i cw8.6 cw9.4 cx3.e cx4.c ' +
      'cx5.7 cx6.2 cy0.a cy1.c cy2.8 cy3.2 cyx.5 cyy.b cyz.3 cz0.1 czu.8 czv.5 czw.5 czx.3 czy.8 czz.1 d0m.1 d0o.1 d0s.1 d0t.2 d0u.2 d0v.5 d0w.1 d1l.2 ' +
      'd1p.1 d1q.2 d1r.3 d1s.1 d1t.1 d2o.5 d2p.2 d3m.1 d3n.2 d4j.1 d4k.1 d4l.1 d5h.2 d5i.1 dkx.2 dky.3 dlu.3 dlv.6 dlw.3 dmr.4 dms.3 dmt.4 dmu.2 dno.1 ' +
      'dnp.4 dnq.3 dnr.4 dok.3 dol.4 dom.7 don.3 doo.1 dph.3 dpi.8 dpj.k dpk.2 dpl.4 dpm.1 dqe.3 dqf.7 dqg.i dqh.l dqi.3 drc.1 drd.7 dre.9 drf.2 drg.1 ' +
      'dsa.9 dsb.4 dsc.3 dsd.3 dse.1 dt6.1 dt7.3 dt8.1 dt9.4 dta.5 dtb.b dtc.2 dty.1 du4.1 du5.1 du6.1 du7.3 du8.5 du9.1 dv3.1 dv4.3 dv5.3 dw1.2 dw2.1 ' +
      'dwz.1 dxw.1 dxy.1 ee9.2 eea.2 eeb.3 eec.1 ef6.2 ef7.3 ef8.2 ef9.1 eg4.3 eg5.1 eg6.1 eh1.3 eh2.1 eh4.1 ehx.1 ehy.7 ehz.4 ei0.6 eit.1 eiu.3 eiv.8 ' +
      'eiw.e eix.9 eiy.2 ejs.7 ejt.c eju.a ejv.2 ekp.3 ekq.d ekr.f eks.3 ekt.1 ell.1 elm.2 eln.9 elo.5 elp.6 elq.1 elr.1 eme.1 emf.1 emj.2 emk.1 eml.1 ' +
      'emm.5 emn.3 emo.5 emp.1 ena.1 enh.1 enk.5 enl.5 eog.1 eoh.1 eoi.2 epf.3 f7l.4 f7m.9 f7n.3 f7o.1 f8j.1 f8k.2 f8l.1 f9h.2 f9i.1 f9j.2 fad.1 fae.1 ' +
      'faf.1 fag.3 fb9.1 fba.3 fbb.b fbc.4 fbd.2 fc6.1 fc7.3 fc8.d fc9.8 fca.5 fcb.1 fd4.1 fd5.b fd6.j fd7.8 fd8.1 fe2.3 fe3.g fe4.4 fe5.2 fe6.1 ff0.4 ' +
      'ff1.6 ff2.6 ff3.3 ff4.1 ff5.1 ffy.2 ffz.3 fg0.4 fg1.3 fgw.1 fgx.2 fgy.1 fht.1 fhu.1 fhv.2 fir.1 fkn.1 g01.4 g02.4 g0y.2 g0z.1 g10.1 g1w.1 g1y.2 ' +
      'g2t.1 g2u.2 g2w.1 g3p.1 g3q.4 g3r.4 g3s.3 g4n.b g4o.9 g4p.6 g4q.1 g5j.2 g5k.4 g5l.7 g5m.7 g5n.2 g5o.1 g6h.2 g6i.7 g6j.i g6k.8 g6l.1 g7f.4 g7g.d ' +
      'g7h.6 g7i.5 g7j.2 g86.2 g87.1 g8c.1 g8d.4 g8e.4 g8f.1 g8g.2 g8h.3 g9e.7 g9f.1 gaa.1 gab.3 gb8.1 gc6.1 gd3.2 gsh.2 gtd.1 gua.4 gub.2 gue.1 gv8.1 ' +
      'gv9.1 gw4.1 gx2.2 gx3.1 gx4.4 gx5.1 gx6.2 gxz.2 gy0.5 gy1.a gy2.6 gyw.2 gyx.8 gyy.e gyz.c gz0.4 gzu.4 gzv.h gzw.i gzx.9 gzy.2 h0o.1 h0s.8 h0t.h ' +
      'h0u.8 h0v.7 h0w.1 h1p.2 h1q.4 h1r.4 h1s.6 h1t.5 h1u.3 h1v.2 h2m.1 h2p.2 h2q.3 h2r.b h2s.1 h3k.1 h3n.1 h3o.2 hlu.1 hpi.1 hpk.3 hqg.5 hqh.3 hqi.2 ' +
      'hqj.1 hrd.9 hre.a hrf.6 hrg.1 hsa.5 hsb.o hsc.i hsd.5 ht6.1 ht7.5 ht8.s ht9.i hta.9 htb.4 hu4.1 hu5.f hu6.i hu7.6 hu8.4 hu9.2 hv2.5 hv3.4 hv5.4 ' +
      'hv6.3 hv7.5 hv8.4 hvz.1 hw0.1 hw3.4 hw4.7 hw5.1 ig2.1 iix.2 ijs.2 ijt.3 iju.2 ijv.2 ijw.2 ikp.2 ikq.5 ikr.b iks.a ilm.3 iln.5 ilo.8 ilp.8 ilq.6 ' +
      'imk.6 iml.h imm.w imn.8 ini.f inj.g ink.5 inl.4 iog.3 ioh.1 ioi.2 ioj.3 iok.3 ipb.1 ipd.1 ipe.2 ipg.1 iph.2 iq8.1 iqe.1 ir7.1 jbe.1 jc8.1 jca.7 ' +
      'jd5.4 jd6.6 jd7.3 jd8.4 jd9.1 je1.1 je2.5 je3.3 je4.c je5.7 je6.1 jf0.4 jf1.g jf2.9 jf3.3 jfx.2 jfy.3 jfz.f jg0.3 jgu.3 jgv.m jgw.g jgx.4 jgz.2 ' +
      'jhq.1 jhr.2 jhs.7 jht.2 jhu.3 jhv.4 jhw.1 jhx.2 jio.2 jip.3 jis.1 jit.3 jiu.1 jjm.2 jjr.2 k4p.1 k5l.1 k5m.2 k5n.2 k6i.4 k6j.2 k6k.a k6l.8 k7f.3 ' +
      'k7g.a k7h.7 k7i.9 k8d.8 k8e.7 k8f.1 k8g.1 k9a.3 k9b.6 k9c.6 k9d.2 ka7.3 ka8.2 ka9.3 kaa.4 kab.3 kac.1 kb5.3 kb6.2 kb7.1 kb8.3 kb9.2 kba.1 kc3.1 ' +
      'kc7.1 kc8.1 kcz.1 ky1.1 ky3.1 kyz.3 kz0.2 kzu.1 kzv.3 kzw.3 kzx.7 kzy.1 l0s.6 l0t.d l0u.9 l1o.1 l1p.2 l1q.4 l1r.7 l1s.5 l1t.1 l2n.3 l2o.a l2p.6 ' +
      'l2q.3 l2r.1 l3k.2 l3l.a l3m.9 l3n.3 l4h.1 l4i.6 l4j.8 l4k.3 l4l.2 l4m.2 l5f.1 l5g.2 l5h.4 l5i.1 l7b.1 lrg.1 lsa.1 lsb.2 lsc.2 lsd.1 lt6.1 lt7.3 ' +
      'lt8.4 lt9.6 lta.7 lu3.1 lu5.8 lu6.a lu7.8 lu8.1 lv0.1 lv2.a lv3.e lv4.7 lv5.2 lvy.1 lvz.2 lw0.6 lw1.7 lw2.1 lw3.3 lww.1 lwx.2 lwy.7 lwz.5 lx0.2 ' +
      'lxu.4 lxv.3 lxw.7 lxx.2 lxy.1 ly0.2 lyr.1 lyt.1 lyu.2 lyw.1 lyx.3 lzq.2 lzu.1 mjv.1 mkq.1 mkr.1 mks.1 mlo.5 mlp.1 mlq.2 mmk.4 mml.2 mmm.3 mmn.4 ' +
      'mng.1 mnh.2 mni.7 mnj.c mnk.5 mnl.1 moe.4 mof.a mog.a moh.7 moi.2 mpb.4 mpc.b mpd.9 mpe.5 mpf.5 mpg.2 mph.1 mq9.5 mqa.1 mqb.2 mqc.4 mqd.1 mr7.4 ' +
      'mr8.4 mr9.8 mra.2 mrb.1 ms1.1 ms5.1 ms6.7 ms7.5 ms8.2 mt0.1 nf1.1 nfy.7 nfz.2 ngu.3 ngv.2 ngw.1 ngx.1 nhr.1 nhs.4 nht.3 nhv.1 nio.1 nip.6 niq.5 ' +
      'nir.2 nis.2 njl.1 njm.2 njn.2 njo.3 njp.2 njq.3 njr.2 nkh.1 nkj.3 nkk.3 nkl.4 nkm.3 nkn.3 nko.2 nld.1 nlg.2 nlh.1 nli.2 nlk.2 nll.2 nlm.1 nmf.1 ' +
      'nmg.1 o8f.1 oa9.2 ob7.1 ob8.1 oc2.1 oc4.1 ocx.1 od1.3 od2.3 od3.1 od4.1 odx.3 odz.4 oe0.1 oe1.1 oev.2 oew.5 oex.4 oez.1 ofu.1 ofv.1 p4i.1 p5f.1 ' +
      'p5g.3 p5h.1 p6c.1 p6d.2 p6e.3 p6f.1 p7b.1 p7c.1 p88.2 p8a.1',
  },
  {
    title: "Tears of Steel",
    android: '#0b242d',
    histogram:
      '0.e 1.7 2.1 w.i x.15 y.o z.4 1s.1 1t.c 1u.14 1v.12 1w.9 1x.1 2p.1 2q.d 2r.10 2s.s 2t.7 2u.2 2v.2 2w.1 3n.6 3o.b 3p.2 ' +
      '3q.2 3r.2 3s.2 3u.2 3w.1 4k.1 4l.1 4m.1 4n.1 4o.1 4p.1 4q.2 4r.1 4s.1 5k.2 5l.1 5m.1 5n.1 5p.2 6i.1 6k.1 6l.3 7f.2 7g.2 ' +
      '7h.1 7i.2 7j.2 7k.1 8e.1 8f.2 8g.1 8h.1 9b.1 9c.6 9d.2 9e.1 a8.2 a9.2 aa.1 ab.1 b4.1 b6.2 b7.1 b8.1 c2.1 c3.2 d0.3 d1.2 ' +
      'dx.1 et.1 eu.3 ev.3 fs.1 sg.4 sh.2 si.1 tc.4 td.o te.b u8.2 u9.h ua.1g ub.v uc.7 v5.2 v6.6 v7.x v8.1g v9.9 va.1 vb.1 w2.1 ' +
      'w3.6 w4.x w5.y w6.9 w7.1 x0.7 x1.d x2.6 x4.1 xx.2 xy.8 y3.1 yz.1 zy.1 11q.1 11r.1 11s.1 12o.2 13j.1 13l.1 13m.2 14i.1 14j.2 15f.1 ' +
      '15g.1 15i.1 16c.2 16e.2 179.1 17a.1 185.1 186.1 187.2 194.1 1a0.1 1kw.1 1kx.2 1ky.1 1ls.1 1lt.3 1lu.2 1mo.1 1mp.6 1mq.u 1mr.f 1ms.2 1nl.2 1nm.g ' +
      '1nn.19 1no.f 1np.6 1nr.2 1oi.3 1oj.d 1ok.m 1ol.18 1om.f 1pg.2 1ph.r 1pi.x 1pj.a 1pk.1 1qd.1 1qe.h 1qf.6 1qg.2 1qh.1 1rb.2 1rd.1 1rg.1 1sb.1 1sc.1 ' +
      '1t7.1 1t8.1 1t9.2 1v3.1 1v7.1 1w2.2 1wz.1 1ys.1 1zp.1 20o.1 21k.1 22e.1 22h.1 2dc.1 2de.3 2e8.1 2e9.3 2ea.2 2eb.1 2f4.1 2f5.6 2f6.9 2f7.4 2f8.1 ' +
      '2g0.1 2g2.b 2g3.x 2g4.f 2g5.2 2gw.1 2gx.1 2gy.2 2gz.c 2h0.s 2h1.i 2h2.3 2hw.8 2hx.b 2hy.o 2hz.b 2i0.6 2i1.1 2it.2 2iu.j 2iv.8 2iw.8 2ix.5 2jq.2 ' +
      '2jr.d 2js.3 2jt.1 2ju.1 2kr.1 2lp.1 2lq.1 2nk.1 2og.1 2oj.1 2pa.1 2pe.1 2pf.2 2qa.1 2qb.1 2r7.1 2r9.2 2s5.1 2s6.1 2t5.1 2tz.2 35u.1 36q.1 36r.1 ' +
      '37k.1 37l.2 37n.1 38g.1 38h.1 38i.4 38j.5 38k.4 38l.1 39c.1 39e.2 39f.a 39g.f 39h.a 3a8.2 3ab.2 3ac.k 3ad.h 3ae.8 3af.6 3ag.1 3b9.8 3ba.o 3bb.q ' +
      '3bc.8 3bd.2 3c5.2 3c6.5 3c7.f 3c8.c 3c9.1 3ca.3 3d3.2 3d4.a 3d5.3 3d6.2 3d8.1 3e8.1 3ey.1 3f1.1 3f3.1 3g0.1 3g2.1 3gx.1 3hr.1 3hs.1 3hv.2 3is.1 ' +
      '3km.1 3lj.1 3mf.1 3mg.1 3nb.1 3nc.2 3nd.1 3ne.1 3o8.1 3o9.1 3qz.1 403.1 404.1 40w.1 410.1 41u.1 41v.3 41w.4 41x.3 42p.1 42q.3 42r.1 42s.g 42t.x ' +
      '42u.h 42w.1 43k.1 43l.2 43m.1 43o.1 43p.a 43q.k 43r.a 43s.8 44g.1 44h.1 44l.2 44m.a 44n.f 44o.l 44p.6 44q.5 45j.6 45k.f 45l.6 45m.3 46g.3 46h.2 ' +
      '46i.3 46k.1 47d.1 4c3.1 4cz.1 4d2.1 4dy.1 4dz.2 4fs.1 4ft.1 4hm.1 4ih.1 4qr.1 4sl.1 4td.2 4te.1 4tf.1 4tg.1 4u9.1 4ub.1 4v6.1 4v7.1 4v8.3 4v9.6 ' +
      '4va.3 4w0.1 4w1.2 4w2.2 4w3.1 4w4.6 4w5.c 4w6.m 4w7.a 4w8.1 4ww.3 4wx.6 4wy.3 4x1.1 4x2.c 4x3.m 4x4.a 4x6.1 4xt.1 4xu.1 4xw.1 4xy.2 4xz.a 4y0.h ' +
      '4y1.o 4y2.5 4y3.3 4y4.2 4yw.2 4yx.c 4yy.6 4yz.2 4z0.2 4zt.1 4zu.3 50u.1 56c.1 56f.1 56g.1 57b.1 57c.1 57d.1 587.1 588.1 589.2 595.2 596.2 5a1.1 ' +
      '5k4.1 5l0.1 5lw.1 5mr.1 5nm.3 5nn.1 5np.3 5oh.1 5ok.3 5ol.4 5om.5 5on.1 5oo.1 5pd.3 5pe.2 5pf.6 5pg.2 5ph.4 5pi.8 5pj.c 5pk.3 5pl.1 5q8.1 5q9.4 ' +
      '5qa.4 5qc.3 5qe.2 5qf.3 5qg.m 5qh.f 5qi.3 5r4.1 5r5.2 5r8.1 5rb.3 5rc.3 5rd.d 5re.d 5rf.6 5rg.2 5s8.1 5s9.1 5sa.2 5sb.2 5t7.1 5t8.3 5u6.1 5zr.1 ' +
      '60o.1 62j.1 64b.1 6dh.1 6f5.1 6gz.2 6h0.1 6h1.2 6h2.2 6hw.1 6hx.3 6hy.4 6hz.6 6i0.3 6io.1 6ip.2 6iq.2 6ir.2 6is.6 6it.6 6iu.3 6iv.6 6iw.g 6ix.7 ' +
      '6iz.1 6jk.1 6jl.4 6jm.b 6jn.6 6jo.4 6jp.1 6jr.3 6js.c 6jt.f 6ju.7 6jv.4 6jx.1 6kh.3 6ki.2 6kl.1 6km.1 6kn.1 6ko.4 6kp.4 6kq.b 6kr.c 6ks.5 6kt.2 ' +
      '6ll.1 6ln.5 6lo.5 6lp.2 6mk.2 6mm.1 6ni.1 6nj.2 6og.1 6oh.1 6t3.1 6u2.1 6vv.1 6ws.1 75x.1 76v.1 78i.1 79e.1 79g.1 7ad.1 7ae.2 7ah.1 7b9.3 7ba.4 ' +
      '7bb.3 7bc.7 7bd.3 7c2.3 7c3.1 7c4.8 7c5.b 7c6.c 7c7.8 7c8.c 7c9.i 7ca.7 7cb.2 7cw.1 7cx.5 7cy.7 7cz.5 7d0.4 7d1.3 7d2.1 7d3.2 7d5.9 7d6.d 7d7.a ' +
      '7d8.4 7d9.1 7da.2 7dt.3 7du.p 7dv.7 7dx.1 7e0.1 7e1.2 7e2.1 7e3.g 7e4.e 7e5.4 7e6.1 7e7.2 7ey.2 7ez.2 7f0.4 7f1.2 7f2.1 7f3.1 7fy.1 7hs.1 7kn.2 ' +
      '7mf.1 7mg.1 7ne.1 7ob.1 7p8.2 808.1 813.1 81u.1 81v.1 82q.1 82s.1 82v.2 83p.1 83q.3 83r.2 83s.4 84j.1 84k.1 84l.3 84m.5 84n.4 84o.8 84p.9 84q.2 ' +
      '85f.6 85g.e 85h.5 85i.6 85j.7 85k.b 85l.8 85m.9 85n.8 85o.2 85p.1 868.1 869.3 86a.8 86b.b 86c.6 86d.2 86e.3 86g.1 86h.2 86i.4 86j.c 86k.h 86l.5 ' +
      '86m.2 875.5 876.k 877.7 878.4 879.1 87a.1 87e.1 87f.3 87g.e 87h.7 87i.6 87j.2 88b.2 88c.2 88d.5 88e.5 88h.1 89a.3 89b.1 89d.1 8a9.1 8d2.1 8ex.1 ' +
      '8fu.1 8fv.1 8gq.1 8gr.1 8hn.1 8uh.1 8vb.1 8w2.1 8w6.1 8w8.1 8x3.6 8x4.2 8x5.1 8x6.1 8xv.1 8xw.1 8xx.4 8xy.4 8xz.2 8y0.b 8y1.9 8y2.4 8y3.2 8yr.2 ' +
      '8ys.3 8yt.8 8yu.9 8yv.5 8yw.8 8yx.3 8yy.a 8yz.d 8z0.g 8z3.1 8zk.1 8zl.8 8zm.d 8zn.5 8zo.b 8zp.3 8zq.4 8zr.5 8zu.1 8zv.6 8zw.c 8zx.f 8zy.8 8zz.1 ' +
      '90g.2 90h.6 90i.g 90j.8 90k.6 90l.2 90m.2 90o.1 90p.2 90r.1 90s.9 90t.i 90u.a 90w.2 91m.1 91p.1 91q.4 91r.2 92n.1 93n.1 94k.1 97a.1 996.2 997.1 ' +
      '9a4.2 9b1.1 9jc.1 9ms.1 9mv.1 9om.1 9oo.1 9pj.2 9pk.1 9qf.1 9qg.6 9qh.4 9r9.1 9ra.6 9rb.8 9rc.7 9rd.a 9re.b 9rf.5 9rg.5 9s1.1 9s3.1 9s4.1 9s5.3 ' +
      '9s6.7 9s7.b 9s8.8 9s9.4 9sa.7 9sb.g 9sc.s 9sd.t 9se.2 9sw.2 9sx.2 9sy.a 9sz.c 9t0.7 9t1.5 9t2.2 9t3.2 9t4.2 9t6.1 9t7.3 9t8.c 9t9.g 9ta.f 9tb.a ' +
      '9tc.1 9te.1 9tt.5 9tu.g 9tv.c 9tw.9 9tx.4 9ty.3 9u0.2 9u3.1 9u4.1 9u5.8 9u6.d 9u7.a 9u8.3 9us.1 9ut.1 9uu.1 9v2.1 9v3.7 9v4.1 9v5.1 9v7.1 9w2.1 ' +
      '9xx.1 a1l.1 a2i.1 a2l.1 a3g.2 a4c.1 ah2.1 ahx.1 ahy.3 ahz.2 aiu.1 aiv.1 aiw.3 aix.2 aiz.1 aj0.1 ajr.1 ajs.4 ajt.8 aju.5 ajv.3 akm.2 akn.6 ako.8 ' +
      'akp.4 akq.7 akr.7 aks.a akt.j aku.1 ald.1 ale.1 alg.2 alh.4 ali.3 alj.5 alk.6 all.6 alm.2 aln.6 alo.g alp.w alq.g alr.2 am8.1 am9.4 ama.d amb.k ' +
      'amc.a amd.9 ame.c amf.4 amg.3 ami.1 amj.1 amk.3 aml.8 amm.g amn.8 amo.6 amp.1 amr.1 an4.1 an5.3 an6.1 an7.d an8.c an9.c ana.1 anb.3 anc.1 ang.2 ' +
      'anh.1 ani.3 anj.a ank.2 anm.1 aod.1 aoe.1 aog.2 aoh.2 aoi.1 avv.1 avx.1 b8q.1 bbb.3 bbc.1 bc8.2 bc9.4 bd4.2 bd5.3 bd6.5 bd7.c bd8.1 bdz.1 be0.1 ' +
      'be1.3 be2.2 be3.7 be4.b be5.e be6.g be7.3 bep.1 beq.2 bes.4 bet.2 beu.7 bev.3 bew.4 bex.4 bey.4 bez.1 bf0.5 bf1.h bf2.1j bf3.e bf4.1 bfl.1 bfm.9 ' +
      'bfn.g bfo.i bfp.m bfq.9 bfr.a bfs.6 bft.3 bfu.2 bfv.2 bfw.2 bfx.4 bfy.c bfz.e bg0.a bg1.7 bg4.2 bgh.1 bgi.3 bgj.6 bgk.a bgl.c bgm.a bgn.3 bgo.2 ' +
      'bgp.2 bgr.1 bgs.2 bgw.6 bgx.c bgy.1 bgz.1 bhg.1 bhi.1 bhs.2 bht.4 bhu.1 bhv.1 bmj.1 bnh.1 boa.1 bob.1 bze.1 c15.1 c17.1 c3s.1 c3t.1 c3u.1 c4o.1 ' +
      'c4p.5 c4q.1 c5l.4 c5m.5 c5n.5 c5o.2 c6i.5 c6j.5 c6k.d c6l.4 c7c.3 c7d.5 c7e.4 c7f.7 c7g.a c7h.e c7i.e c7j.g c7k.3 c82.1 c83.1 c84.3 c85.2 c86.2 ' +
      'c87.8 c88.7 c89.a c8a.5 c8b.4 c8c.2 c8d.6 c8e.i c8f.r c8g.d c8h.1 c8i.1 c8y.2 c8z.a c90.o c91.o c92.l c93.b c94.a c95.5 c96.4 c97.2 c99.1 c9a.1 ' +
      'c9b.c c9c.l c9d.f c9e.1 c9f.1 c9v.1 c9w.7 c9x.a c9y.b c9z.g ca0.4 ca1.3 ca2.1 ca5.1 ca8.2 ca9.7 caa.6 cab.1 cav.1 caw.1 cb3.1 cb6.1 cb7.1 cb8.1 ' +
      'cc3.1 ccz.1 cgt.1 cim.1 cr0.1 cru.1 cve.1 cw8.1 cwd.1 cx3.2 cx4.1 cx5.1 cx8.1 cy2.2 cy3.1 cyy.2 cyz.2 cz0.3 czu.2 czv.4 czw.6 czx.9 czy.3 d0l.1 ' +
      'd0n.1 d0o.4 d0p.a d0q.3 d0r.5 d0s.4 d0t.7 d0u.a d0v.b d0w.4 d1g.3 d1h.3 d1i.8 d1j.a d1k.9 d1l.8 d1m.6 d1n.7 d1o.3 d1p.5 d1q.8 d1r.j d1s.r d1t.7 ' +
      'd1u.2 d2b.3 d2c.5 d2d.h d2e.l d2f.i d2g.c d2h.a d2i.2 d2j.3 d2n.1 d2o.7 d2p.h d2q.9 d2r.1 d39.6 d3a.7 d3b.8 d3c.b d3d.5 d3e.2 d3i.1 d3j.1 d3l.2 ' +
      'd3m.c d3n.7 d3o.1 d4j.1 d4k.2 d4l.1 d5g.1 d5h.1 d5j.1 d8a.1 d95.1 da0.1 db3.1 dpo.1 dpp.1 dqi.1 dqj.1 drf.2 dsa.1 dsb.3 dsc.2 dsd.3 dse.2 dt7.2 ' +
      'dt8.5 dt9.6 dta.c dtb.7 dtc.1 du0.1 du1.4 du2.8 du3.5 du4.7 du5.3 du6.c du7.a du8.9 du9.3 dua.2 dus.1 dut.2 duu.5 duv.e duw.e dux.c duy.8 duz.e ' +
      'dv0.1 dv1.2 dv2.8 dv3.6 dv4.j dv5.m dv6.7 dv7.2 dv8.1 dvo.2 dvp.4 dvq.m dvr.y dvs.s dvt.e dvu.2 dvv.7 dvw.1 dvx.1 dvy.2 dvz.2 dw0.3 dw1.7 dw2.g ' +
      'dw3.f dw4.5 dwl.1 dwm.4 dwn.b dwo.5 dwp.3 dwq.2 dwt.2 dwv.1 dww.1 dwx.2 dwy.1 dwz.9 dx0.2 dx1.2 dx2.1 dxl.1 dxn.1 e3h.1 e4e.1 eek.1 efh.1 eix.1 ' +
      'eiy.1 ejt.1 eju.3 ekr.1 eks.3 ekt.5 eku.1 elm.1 eln.1 elp.1 elq.6 emk.1 eml.1 emm.b emn.7 emo.1 emp.1 end.3 ene.9 enf.5 eng.3 enh.3 eni.2 enj.9 ' +
      'enk.k enl.9 enm.5 eo6.2 eo7.n eo8.t eo9.n eoa.c eob.9 eoc.7 eod.6 eof.4 eog.5 eoh.i eoi.j eoj.8 eok.4 ep2.1 ep3.o ep4.1g ep5.o ep6.b ep7.4 ep8.5 ' +
      'ep9.5 epa.1 epb.1 epd.1 epe.8 epf.f epg.9 eph.6 epz.1 eq0.4 eq1.2 eq2.3 eq3.2 eq4.1 eq8.1 eq9.1 eqb.3 eqc.8 eqd.6 er4.1 er9.3 era.1 evx.1 ewu.1 ' +
      'exr.1 f7x.1 fc9.1 fca.1 fcg.1 fd5.1 fd7.1 fd8.4 fd9.1 fe3.1 fe4.2 fe5.5 fe6.5 fe7.2 fez.1 ff0.1 ff1.2 ff2.8 ff3.g ffx.2 ffy.2 ffz.6 fg0.a fg1.2 ' +
      'fg2.2 fgo.1 fgp.1 fgq.c fgr.a fgs.5 fgt.6 fgu.4 fgv.6 fgw.e fgx.9 fgy.8 fgz.7 fh0.1 fhi.1 fhj.b fhk.17 fhl.1l fhm.r fhn.l fho.2 fhp.6 fhq.5 fhr.5 ' +
      'fhs.2 fht.d fhu.d fhv.v fhw.e fhx.6 fif.4 fig.q fih.12 fii.k fij.f fik.4 fil.2 fim.4 fin.2 fio.2 fip.1 fiq.2 fir.1 fis.g fit.g fiu.8 fjd.1 fje.1 ' +
      'fjf.4 fjg.1 fjh.1 fjo.1 fjp.6 fjq.7 fkn.1 fnf.1 fpb.1 fq6.1 fxo.1 g23.1 g5m.1 g5o.1 g5p.3 g6j.2 g6l.7 g6m.1 g6n.2 g7g.2 g7h.3 g7i.4 g7j.5 g7k.2 ' +
      'g7l.1 g8c.1 g8d.2 g8e.1 g8f.e g8g.j g8h.2 g99.2 g9a.2 g9b.3 g9c.8 g9d.c g9e.2 g9f.1 g9g.1 ga1.4 ga2.7 ga3.a ga4.8 ga5.5 ga6.9 ga7.2 ga8.8 ga9.c ' +
      'gaa.9 gab.4 gac.8 gaw.3 gax.11 gay.1u gaz.11 gb0.d gb1.b gb2.8 gb3.9 gb4.5 gb5.3 gb6.8 gb7.f gb8.c gb9.d gba.4 gbb.1 gbr.1 gbs.2 gbt.h gbu.z gbv.f ' +
      'gbw.3 gbx.2 gby.2 gbz.5 gc0.1 gc1.2 gc4.3 gc5.f gc6.a gc7.3 gcr.1 gct.1 gcv.2 gd1.3 gd2.5 gd3.7 gr2.1 gup.1 gvl.1 gy3.1 gz0.2 gz1.a gz2.4 gz5.1 ' +
      'gzx.2 gzy.8 gzz.6 h0v.g h0w.j h0x.2 h1q.2 h1r.5 h1s.l h1t.9 h1u.2 h2k.1 h2l.1 h2n.5 h2o.7 h2p.a h2q.8 h2r.3 h2s.1 h2t.1 h3e.2 h3f.7 h3g.g h3h.7 ' +
      'h3i.2 h3j.4 h3k.7 h3l.8 h3m.d h3n.d h3o.9 h3p.5 h48.2 h49.a h4a.1d h4b.1s h4c.1a h4d.f h4e.6 h4f.1 h4g.7 h4h.6 h4i.4 h4j.5 h4k.k h4l.j h4m.c h4n.6 ' +
      'h55.2 h56.e h57.z h58.l h59.6 h5a.5 h5b.5 h5c.2 h5d.3 h5e.2 h5f.1 h5g.1 h5h.5 h5i.k h5j.g h5k.2 h64.1 h6e.2 h6f.g h6g.c h6z.1 h7c.1 h7d.3 h97.1 ' +
      'h98.1 hn2.1 hpn.1 hql.1 hqp.1 hrg.1 hri.1 hrj.1 hsc.1 hsd.3 hse.5 hsf.1 hsg.1 ht8.1 ht9.1 hta.2 htb.b htc.3 htd.2 hu6.1 hu7.6 hu8.d hu9.g hua.2 ' +
      'hv0.2 hv3.1 hv4.3 hv5.r hv6.8 hv7.2 hvy.2 hw0.5 hw1.8 hw2.b hw3.5 hw4.4 hw5.1 hwq.6 hwr.6 hws.9 hwt.4 hwu.a hwv.3 hwx.6 hwy.8 hwz.b hx0.b hx1.6 ' +
      'hx2.1 hxl.1 hxm.b hxn.12 hxo.1r hxp.1l hxq.k hxr.a hxs.4 hxt.8 hxu.2 hxv.3 hxw.1 hxx.9 hxy.h hxz.g hy0.2 hyj.5 hyk.h hyl.j hym.8 hyn.2 hyo.3 hyp.1 ' +
      'hyq.1 hyt.1 hyu.6 hyv.m hyw.b hyx.1 hzj.1 hzq.1 hzs.8 hzt.9 i0m.1 i0p.1 i3g.2 i3j.1 icu.1 icw.1 ihb.1 ihf.1 ii4.1 ij1.2 ijy.1 ik0.1 ikt.1 iku.1 ' +
      'ikx.1 iky.1 ilr.4 ils.1 ilt.1 imm.2 imn.5 imo.8 imp.2 inj.1 ink.2 inl.g inm.g ioa.1 ioe.3 iog.1 ioh.8 ioi.k ioj.7 iok.4 ip7.1 ip8.1 ip9.1 ipa.2 ' +
      'ipb.2 ipd.8 ipe.6 ipf.d ipg.9 iph.2 ipi.2 ipj.1 iq2.1 iq3.2 iq4.8 iq5.c iq6.8 iq7.2 iq8.2 iq9.3 iqa.8 iqb.c iqc.b iqd.c iqe.a iqf.5 iqg.1 iqz.d ' +
      'ir0.10 ir1.1u ir2.1y ir3.n ir4.9 ir5.7 ir6.9 ir7.e ir8.5 ir9.8 ira.f irb.i irc.j ird.2 irw.3 irx.8 iry.m irz.d is0.2 is1.4 is2.2 is4.1 is5.1 is7.7 ' +
      'is8.j is9.k isx.1 it4.1 it5.5 it6.3 j3j.1 j4g.1 jbi.1 jbp.1 jce.2 jcl.1 jd8.1 jdc.1 je6.2 je8.1 je9.1 jf3.1 jf4.2 jf5.1 jfz.1 jg0.4 jg1.7 jg2.4 ' +
      'jgx.1 jgy.g jgz.6 jhs.1 jhu.2 jhv.c jhw.7 jim.1 jin.2 jio.3 jiq.2 jir.b jis.a jit.j jiu.3 jjg.2 jjh.3 jji.d jjj.9 jjk.1 jjm.3 jjn.5 jjo.a jjp.o ' +
      'jjq.d jjr.6 jjs.3 jjt.2 jkc.2 jkd.e jke.1p jkf.1h jkg.p jkh.9 jki.4 jkj.2 jkk.5 jkl.8 jkm.8 jkn.l jko.l jkp.n jkq.2 jl9.1 jla.5 jlb.d jlc.3 jle.2 ' +
      'jlf.3 jlg.2 jlh.1 jli.2 jlj.1 jlk.7 jll.q jlm.i jln.2 jmh.3 jmi.3 jmj.2 jzm.1 k6p.2 k7j.1 k7l.1 k8g.2 k8h.1 k8i.1 k9d.5 k9e.5 k9h.1 ka8.1 ka9.3 ' +
      'kaa.3 kab.5 kac.4 kad.1 kb6.1 kb7.6 kb8.8 kb9.2 kbb.1 kbx.1 kc0.1 kc1.2 kc2.2 kc3.2 kc4.b kc5.g kc6.b kc7.a kc8.1 kcu.1 kcv.2 kcw.3 kcx.2 kcy.1 ' +
      'kcz.1 kd0.3 kd1.c kd2.k kd3.q kd4.8 kd5.6 kd6.1 kdq.1 kdr.i kds.13 kdt.k kdu.5 kdv.3 kdw.2 kdx.4 kdy.7 kdz.d ke0.z ke1.w ke2.k ke3.1 keo.4 ker.4 ' +
      'ket.3 keu.3 kev.5 kew.2 kex.2 key.h kez.8 kfu.1 kfv.4 kup.1 kxg.1 l02.1 l0y.1 l1s.1 l1t.2 l1u.2 l2p.1 l2q.4 l2r.2 l2s.1 l2u.1 l3i.1 l3l.1 l3m.1 ' +
      'l3n.1 l3o.3 l4j.3 l4k.5 l4l.4 l4m.7 l5h.4 l5i.q l5j.9 l5k.3 l66.1 l69.2 l6b.1 l6d.1 l6e.7 l6f.m l6g.x l6h.d l6i.6 l6j.1 l74.a l75.i l76.6 l77.4 ' +
      'l78.2 l79.3 l7a.6 l7b.a l7c.h l7d.s l7e.10 l7f.f l7g.1 l83.3 l84.1 l86.2 l87.2 l88.1 l89.3 l8a.4 l8b.d l8c.1 l99.1 lv7.2 lv9.1 lw1.2 lw2.2 lw4.3 ' +
      'lw5.1 lw6.1 lwz.2 lx0.6 lx1.3 lx3.1 lxt.1 lxw.3 lxx.4 lxy.7 lxz.3 ly0.2 ly1.1 lyr.1 lys.1 lyt.1 lyu.5 lyv.d lyw.b lyx.3 lyy.2 lyz.1 lzm.1 lzp.1 ' +
      'lzr.1 lzs.q lzt.14 lzu.h lzv.3 lzw.1 m0j.2 m0k.2 m0l.2 m0m.4 m0n.6 m0o.8 m0p.m m0q.15 m0r.17 m0s.7 m1l.4 m1m.3 m1n.b m1o.8 m1p.2 m2k.1 m2l.2 moj.2 ' +
      'mok.1 mop.1 mpf.2 mpg.1 mph.2 mpi.1 mqb.2 mqc.3 mqd.4 mqe.2 mqf.1 mqh.1 mr9.2 mra.1 mrb.5 mrc.2 mrd.1 ms5.1 ms7.1 ms8.h ms9.b msa.2 mt2.2 mt3.1 ' +
      'mt4.1 mt5.i mt6.1f mt7.h mt8.4 mt9.1 mtz.2 mu0.3 mu1.b mu2.m mu3.1o mu4.19 mu5.7 muy.3 muz.6 mv0.m mv1.7 mv2.1 mvw.1 nit.1 niv.1 njq.2 njr.2 njs.3 ' +
      'njt.1 nko.3 nkp.5 nll.7 nlm.f nln.3 nmf.1 nmi.b nmj.17 nmk.l nml.2 nnd.1 nne.3 nnf.c nng.1p nnh.3c nni.b nnj.1 nob.3 noc.1 nod.9 noe.7 nof.1 npa.1 ' +
      'npb.1 obb.1 obc.1 oc6.1 od3.1 od4.1 od5.1 oe2.3 oey.1 of0.5 of1.1 ofv.2 ofw.7 ofx.a ofy.4 ogq.1 ogs.5 ogt.t ogu.2i ogv.6 ohp.1 ohq.f ohr.c p3s.1 ' +
      'p4o.4 p5k.1 p5l.1 p6f.1 p6j.1 p7f.1 p7g.1 p7h.1 p8f.1 p98.1 p99.3 p9a.7 p9b.7 pa5.3 pa6.e pa7.5v',
  },
  {
    title: "the ninth film of the demo row",
    android: '#2d260b',
    histogram:
      '0.1t 1.m 2.c 3.3 4.4 5.2 6.1 9.1 a.1 w.19 x.e y.1 z.2 10.1 1s.t 1t.15 1u.g 1v.5 1x.1 1z.1 2o.c 2p.m 2q.p 2r.b ' +
      '2s.1 2v.1 3k.1 3l.g 3m.c 3n.7 4h.2 4i.6 4j.1 4l.2 4m.1 5d.1 5e.3 5f.1 5h.1 5i.2 6i.1 79.1 7c.3 7d.1 7e.1 81.1 88.1 89.1 ' +
      'a3.1 b1.1 bz.1 ct.1 cu.1 sg.s sh.a si.3 sj.4 tc.p td.h te.8 tf.5 tg.1 th.1 ti.1 tk.1 u8.s u9.15 ua.t ub.6 v4.o v5.1o v6.2k ' +
      'v7.l v8.2 w0.e w1.f w2.1k w3.1r w4.a ww.9 wx.4 wy.c wz.p x0.8 x1.1 xs.3 xt.2 xv.6 xw.2 xy.1 yq.1 yr.1 yu.2 10j.1 10o.1 11k.1 ' +
      '12h.1 13h.1 14e.1 159.1 180.1 190.1 19v.1 19w.1 1cj.1 1df.1 1fe.1 1ga.1 1kw.8 1kx.4 1ky.2 1kz.1 1l1.1 1ls.p 1lt.d 1lu.9 1lv.2 1lw.1 1lx.1 1mo.13 ' +
      '1mp.h 1mq.n 1mr.e 1ms.7 1mt.1 1nk.z 1nl.p 1nm.1q 1nn.o 1no.5 1np.5 1nq.1 1nr.1 1og.n 1oh.v 1oi.1k 1oj.21 1ok.b 1ol.2 1pc.c 1pd.f 1pe.i 1pf.1c 1pg.p ' +
      '1ph.8 1q8.4 1q9.5 1qa.7 1qb.c 1qc.5 1qd.2 1qf.3 1qg.1 1r5.2 1r6.2 1r7.3 1r9.1 1ra.1 1s2.1 1s3.1 1s7.1 1u0.1 1vk.1 1wn.1 1xo.1 1ym.1 22b.1 22c.1 ' +
      '241.1 243.1 250.2 251.2 254.1 261.1 27t.1 28p.1 29n.1 2dc.3 2de.1 2e8.7 2e9.7 2ea.6 2eb.3 2f4.z 2f5.l 2f6.g 2f7.h 2f8.b 2f9.9 2fb.1 2fe.1 2g0.u ' +
      '2g1.h 2g2.17 2g3.18 2g4.j 2g5.a 2g6.3 2g7.1 2gw.1a 2gx.n 2gy.z 2gz.1i 2h0.i 2h1.6 2h2.1 2h5.1 2hs.q 2ht.m 2hu.d 2hv.15 2hw.w 2hx.8 2hy.5 2hz.1 2io.4 ' +
      '2ip.f 2iq.d 2ir.j 2is.12 2it.6 2iu.3 2iw.1 2jk.4 2jl.2 2jm.3 2jn.5 2jo.2 2jp.3 2jq.1 2js.2 2kg.1 2kh.2 2ki.1 2kj.1 2kp.1 2lf.1 2lg.1 2lj.1 2lk.1 ' +
      '2m8.1 2mj.1 2ne.1 2nf.1 2od.1 2oe.1 2p8.2 2pb.1 2qp.1 2r2.1 2r4.1 2ry.1 2sx.1 2ur.1 2vn.1 2vo.2 2wl.1 2wm.1 2xg.1 2xh.3 2xi.3 2xj.3 2xk.2 2xl.1 ' +
      '2yc.2 2yd.1 2ye.1 2yg.1 34t.1 35o.1 35r.2 35s.2 36o.8 36p.3 36q.3 37k.h 37l.1 37m.6 37n.2 37o.2 37q.2 38g.8 38h.d 38i.t 38j.13 38k.l 38l.k 38m.m ' +
      '38n.d 39c.m 39d.v 39e.11 39f.24 39g.3i 39h.t 39i.b 39j.5 39k.6 39l.1 3a8.1o 3a9.w 3aa.16 3ab.1i 3ac.1o 3ad.p 3ae.8 3af.3 3b4.n 3b5.g 3b6.d 3b7.f 3b8.u ' +
      '3b9.j 3ba.4 3bb.3 3be.1 3c0.1 3c1.7 3c2.b 3c3.9 3c4.7 3c5.d 3c6.7 3c7.2 3cx.1 3cy.3 3cz.4 3d0.1 3d1.1 3d2.1 3d3.1 3dy.1 3ex.1 3ey.1 3ez.1 3fk.1 ' +
      '3gs.1 3gu.1 3hq.1 3in.1 3ji.1 3jj.1 3md.1 3n6.1 3n8.1 3o6.2 3p1.4 3p2.3 3p3.2 3p4.1 3pu.2 3pw.2 3px.5 3py.5 3pz.3 3q0.2 3qs.1 3qu.2 3qv.3 3qx.1 ' +
      '3tn.1 3uj.1 3x9.1 3xa.1 3y5.1 3y6.4 3y7.3 3y9.1 3z4.3 3z6.2 400.3 401.2 402.2 403.1 405.1 40w.7 40x.4 40y.3 40z.e 410.a 411.7 412.8 413.9 414.2 ' +
      '41s.8 41t.9 41u.f 41v.x 41w.u 41x.y 41y.y 41z.v 420.j 421.1 42o.b 42p.v 42q.19 42r.1j 42s.37 42t.9o 42u.1t 42v.l 42w.a 42x.a 42y.2 43k.o 43l.12 43m.15 ' +
      '43n.y 43o.1i 43p.2l 43q.m 43r.4 43s.1 43t.3 44g.d 44h.8 44i.f 44j.g 44k.c 44l.9 44m.c 44n.4 44p.1 44q.2 45c.2 45d.1 45e.1 45f.8 45g.4 45h.5 45i.8 ' +
      '45j.5 45k.1 45n.1 468.2 46b.3 46c.1 46i.1 476.1 478.1 47f.1 488.2 489.1 4az.1 4b4.1 4bw.1 4bz.2 4cu.1 4cw.1 4dp.1 4dq.1 4dr.1 4ds.1 4eq.1 4fo.1 ' +
      '4fp.1 4ft.1 4gj.1 4gk.1 4hg.3 4hh.3 4hi.4 4hj.1 4ic.1 4id.3 4ie.5 4if.1 4j9.2 4ja.1 4jb.1 4jc.1 4k6.1 4k8.1 4l4.1 4l7.1 4m2.1 4nu.1 4nw.1 4nx.1 ' +
      '4os.1 4pq.1 4pr.1 4qi.1 4ql.4 4qm.3 4qn.d 4qo.1 4rk.3 4sg.2 4si.4 4sj.1 4tc.4 4te.5 4tf.6 4tg.5 4th.1 4ti.2 4tj.2 4tk.1 4u8.5 4u9.2 4ua.5 4ub.h ' +
      '4uc.10 4ud.b 4ue.b 4uf.9 4ug.d 4uh.4 4ui.3 4v4.4 4v5.7 4v6.a 4v7.w 4v8.u 4v9.1a 4va.1f 4vb.t 4vc.j 4vd.p 4ve.j 4vf.1 4w0.6 4w1.b 4w2.t 4w3.17 4w4.1v ' +
      '4w5.4s 4w6.gi 4w7.1s 4w8.f 4w9.f 4wa.7 4ww.d 4wx.i 4wy.r 4wz.o 4x0.u 4x1.x 4x2.1o 4x3.o 4x4.3 4x5.4 4x6.2 4x7.2 4xs.j 4xt.b 4xu.b 4xv.b 4xw.5 4xx.5 ' +
      '4xy.c 4xz.8 4y0.5 4y3.1 4y5.1 4y6.1 4yo.3 4yp.1 4yq.1 4yr.1 4ys.4 4yt.1 4yu.1 4yv.5 4yx.1 4yz.1 4zn.1 4zo.1 4zp.1 4zv.1 50p.1 51o.1 52h.1 52l.1 ' +
      '53j.1 54d.1 566.1 569.1 56a.1 56i.1 575.2 576.1 580.1 581.1 583.2 58z.2 593.1 59w.4 59x.4 59y.2 5ar.1 5at.1 5au.1 5av.1 5bm.1 5bp.2 5bq.1 5br.1 ' +
      '5bt.1 5ff.1 5fi.1 5fj.1 5gb.1 5gd.1 5h8.1 5h9.1 5ha.1 5hb.3 5i3.1 5i4.2 5i5.1 5i6.3 5i7.5 5j0.2 5j1.5 5j2.6 5j3.p 5k0.2 5k1.1 5k4.1 5kx.2 5kz.2 ' +
      '5ls.1 5lv.1 5lw.3 5m1.1 5mo.1 5mp.1 5mr.9 5ms.h 5mt.6 5mv.1 5mw.1 5mx.2 5nl.3 5nm.8 5nn.b 5no.d 5np.n 5nq.b 5nr.9 5ns.9 5nt.b 5nu.e 5nv.5 5nw.1 ' +
      '5nx.1 5og.1 5oh.4 5oi.6 5oj.j 5ok.v 5ol.14 5om.1f 5on.11 5oo.r 5op.13 5oq.27 5or.f 5os.3 5pd.3 5pe.5 5pf.g 5pg.v 5ph.19 5pi.2d 5pj.6j 5pk.n 5pl.9 5pm.6 ' +
      '5pn.4 5po.3 5q8.a 5q9.g 5qa.l 5qb.l 5qc.k 5qd.f 5qe.a 5qf.6 5qg.7 5qh.3 5qi.2 5qj.1 5ql.1 5r4.8 5r5.a 5r6.d 5r7.9 5r8.4 5r9.7 5ra.7 5rb.6 5rc.5 ' +
      '5rd.5 5re.1 5s0.2 5s1.2 5s2.2 5s3.2 5s4.1 5s5.1 5s6.2 5s8.2 5s9.3 5sa.3 5sd.1 5sy.1 5t1.2 5t2.1 5t5.1 5t7.1 5u0.1 5vv.1 5vz.1 5wr.1 5ws.1 5ww.1 ' +
      '5xo.1 5xs.1 5xu.1 5ym.1 5yo.2 5yq.1 5yr.1 60g.2 61f.1 61g.1 61h.1 629.1 62b.1 62d.2 62e.1 639.2 63a.1 63c.2 645.1 660.3 663.1 66w.1 67v.1 68t.1 ' +
      '69o.1 69p.1 69q.2 69r.1 6ai.1 6al.2 6am.1 6an.4 6bh.1 6bi.6 6bj.d 6bk.1 6cg.1 6dc.2 6df.1 6dg.1 6e9.1 6ec.1 6f5.3 6f8.1 6f9.3 6fa.2 6fb.2 6fc.1 ' +
      '6g0.1 6g2.2 6g3.3 6g4.7 6g5.7 6g6.3 6g7.4 6g8.1 6g9.1 6ga.2 6gb.1 6gw.2 6gx.1 6gy.3 6gz.5 6h0.5 6h1.7 6h2.8 6h3.4 6h4.5 6h5.9 6h6.6 6h7.t 6h9.1 ' +
      '6ht.2 6hu.3 6hv.8 6hw.7 6hx.c 6hy.e 6hz.o 6i0.h 6i1.l 6i2.n 6i3.h 6i4.4 6i6.2 6io.1 6ip.1 6iq.5 6ir.j 6is.l 6it.h 6iu.k 6iv.q 6iw.1c 6ix.1a 6iy.x ' +
      '6iz.4 6j0.2 6j1.2 6jk.5 6jl.i 6jm.j 6jn.r 6jo.q 6jp.m 6jq.9 6jr.8 6js.a 6jt.2 6jz.2 6kg.3 6kh.g 6ki.j 6kj.f 6kk.a 6kl.9 6km.2 6kn.5 6ko.2 6kq.2 ' +
      '6ks.1 6ld.1 6le.1 6lf.2 6lg.2 6lj.1 6lm.1 6mg.1 6mi.1 6mk.1 6ml.1 6nd.2 6ob.1 6od.1 6pa.2 6q3.1 6q8.2 6r3.2 6rz.2 6s0.1 6s1.1 6s2.1 6s3.1 6sw.1 ' +
      '6sz.1 6t5.1 6tt.1 6tw.3 6tx.1 6ut.2 6uv.1 6vm.1 6vn.1 6vp.1 6vr.2 6vt.1 6wl.1 6xi.2 6ye.1 6yf.1 6yg.2 6zg.1 712.1 719.1 722.1 724.1 725.1 726.2 ' +
      '727.2 731.1 732.1 733.1 73w.2 73x.1 73y.2 73z.7 75u.1 75y.1 76p.1 76q.1 76u.1 77l.1 77o.2 77p.1 77q.1 77r.1 77v.1 78i.1 78j.1 78l.3 78m.4 78n.1 ' +
      '78o.1 78p.1 78q.2 78r.1 79e.1 79f.4 79g.3 79h.8 79i.o 79j.c 79k.2 79l.1 79m.5 79n.1 79p.1 7a8.1 7a9.1 7aa.2 7ab.6 7ac.5 7ad.4 7ae.d 7af.h 7ag.7 ' +
      '7ah.7 7ai.8 7aj.3 7ak.3 7al.2 7am.3 7b5.1 7b7.4 7b8.e 7b9.d 7ba.j 7bb.j 7bc.a 7bd.c 7be.t 7bf.b 7bg.5 7bh.4 7bi.2 7bj.1 7bk.1 7c1.2 7c2.3 7c3.2 ' +
      '7c4.7 7c5.g 7c6.i 7c7.s 7c8.d 7c9.m 7ca.a 7cb.6 7cc.1 7cd.1 7ce.4 7cf.1 7cg.1 7cw.1 7cx.1 7cy.f 7cz.n 7d0.q 7d1.g 7d2.b 7d3.b 7d4.2 7d5.6 7d6.1 ' +
      '7d7.2 7d8.2 7d9.1 7dt.3 7du.d 7dv.l 7dw.a 7dx.4 7dy.6 7dz.4 7e1.9 7e5.1 7e6.1 7eq.1 7er.1 7es.2 7ev.1 7f0.1 7f1.1 7fr.1 7fw.1 7gt.1 7ij.1 7in.1 ' +
      '7io.1 7ir.1 7jc.1 7ji.1 7jk.1 7jl.1 7lf.1 7lk.1 7md.1 7me.1 7n4.1 7oz.1 7qt.1 7qy.2 7sp.1 7tn.1 7uk.1 7ul.1 7um.3 7un.2 7vb.1 7vj.1 7wf.3 7z4.2 ' +
      '7zc.1 800.1 801.1 802.1 803.1 807.1 80z.1 811.1 81v.2 81x.2 81y.a 81z.5 821.1 824.1 82q.1 82r.3 82t.3 82u.5 82v.e 82w.b 82x.3 82y.2 82z.1 832.1 ' +
      '833.1 83k.1 83n.1 83o.3 83p.5 83q.4 83r.a 83s.t 83t.4 83u.4 83x.4 83y.1 83z.5 840.1 84j.1 84k.3 84l.9 84m.e 84n.i 84o.b 84p.a 84q.8 84r.2 84s.6 ' +
      '84t.6 84u.b 84v.5 84w.e 84x.1 85e.1 85f.7 85g.4 85h.7 85i.a 85j.g 85k.c 85l.8 85m.2 85n.1 85o.1 85p.1 85q.1 85s.1 869.1 86a.2 86b.c 86c.k 86d.h ' +
      '86e.9 86f.4 86g.5 86h.5 86i.1 86j.1 86m.1 86n.1 876.1 877.8 878.d 879.c 87b.2 87d.5 87e.1 87i.1 87j.1 884.1 885.2 886.1 88f.1 8b2.1 8b3.1 8cy.1 ' +
      '8du.1 8eq.1 8er.1 8eu.1 8fk.1 8hj.2 8hk.1 8hr.1 8ic.1 8ie.2 8if.1 8ii.1 8k8.1 8k9.1 8l5.1 8l6.1 8m3.1 8nz.1 8or.1 8ov.2 8p1.1 8rp.1 8rq.1 8rt.1 ' +
      '8rv.1 8sg.1 8sl.1 8sp.1 8te.1 8tg.2 8tj.1 8tk.1 8to.1 8ue.2 8uf.1 8uk.1 8v6.1 8v9.1 8va.1 8vb.3 8vh.1 8w2.1 8w4.3 8w8.3 8w9.3 8wa.1 8we.7 8wg.4 ' +
      '8ww.1 8wz.1 8x1.1 8x2.8 8x3.6 8x4.8 8x5.7 8x7.3 8x8.1 8xa.5 8xb.f 8xc.9 8xd.2 8xe.1 8xt.1 8xu.1 8xw.1 8xx.1 8xy.6 8xz.g 8y0.8 8y1.4 8y2.2 8y3.2 ' +
      '8y4.2 8y5.2 8y6.5 8y7.8 8y8.1 8y9.3 8yq.1 8yr.1 8ys.2 8yt.1 8yu.2 8yv.5 8yw.4 8yx.5 8yy.5 8z0.6 8z1.8 8z2.c 8z3.b 8zn.1 8zo.7 8zp.6 8zq.4 8zr.6 ' +
      '8zs.2 8zt.1 8zu.3 8zv.1 8zw.1 8zy.3 8zz.3 90k.1 90l.8 90m.6 90n.1 90q.1 90t.1 90w.2 91h.1 91q.1 92g.1 92l.1 93e.1 94c.1 965.1 974.1 99t.1 99z.1 ' +
      '9bt.1 9co.1 9do.1 9dq.1 9eh.1 9ek.1 9en.1 9fh.1 9k7.1 9kx.1 9l1.1 9l8.1 9lu.1 9m0.1 9mo.1 9ms.2 9my.1 9no.1 9nv.1 9oi.1 9ok.1 9oo.1 9oq.1 9os.1 ' +
      '9pg.2 9ph.1 9pl.3 9pm.1 9pp.1 9pq.1 9pr.2 9pt.2 9qf.1 9qh.4 9qi.1 9ql.2 9qm.3 9qn.2 9qp.1 9r9.1 9rb.3 9rc.1 9rd.3 9rf.1 9rg.1 9rh.1 9ri.n 9rj.35 ' +
      '9rk.9 9rl.1 9s4.1 9s5.1 9s6.1 9s7.1 9s8.2 9sa.3 9sb.1 9sd.2 9se.5 9sf.17 9sg.8 9t1.4 9t2.8 9t3.4 9t4.1 9t8.2 9tc.2 9tw.1 9tx.1 9ty.8 9tz.3 9u0.1 ' +
      '9u1.1 9uv.1 9uw.1 9vt.1 9wg.1 9x0.1 9xm.1 9yh.1 a1c.1 a28.1 a2b.1 a2d.1 a35.1 a45.1 a61.1 a6s.1 a7z.1 a8s.1 a8t.1 a9i.1 abo.1 abu.1 acj.1 adg.1 ' +
      'aed.2 aef.1 aeg.1 aeh.1 aek.1 af6.1 afd.1 aff.1 ag0.2 agw.1 ah0.2 ah5.1 ahx.1 ai1.1 air.1 ait.1 aiu.1 aiy.3 aj5.1 aj6.1 ajq.1 ajs.2 ajt.2 aju.1 ' +
      'ajy.1 ajz.4 akl.1 akn.1 aks.1 aku.1 akv.e akw.8 akx.3 alf.2 ali.1 alj.1 aln.1 alo.1 als.3 alt.2 amf.2 amg.1 amj.1 amk.1 amo.1 amr.1 ana.1 anb.1 ' +
      'anl.1 ap8.1 apw.1 asw.1 at1.1 at6.1 aty.1 aur.1 aut.1 avl.1 axd.1 axf.1 b0e.1 b4c.1 b56.1 b6u.2 b7o.1 b7q.1 b7y.1 b8k.1 b8o.1 b8t.1 b9e.3 b9f.1 ' +
      'b9g.1 baa.1 bac.1 bad.1 bb5.1 bbg.2 bc2.1 bc3.1 bc8.1 bca.2 bcf.1 bcw.2 bd1.1 bd4.1 bd5.1 bd6.2 bdb.1 bdc.2 bdd.2 bdx.1 bdz.1 be3.1 be6.1 be8.3 ' +
      'be9.2 bez.1 bf2.1 bf6.1 bf7.1 bft.1 bfz.2 bg1.1 bg4.1 bgl.1 bh1.1 bhi.1 bhp.1 bhx.1 bim.1 bjg.1 bjh.1 bkg.1 bn6.1 bnc.1 bo3.1 bov.1 bow.1 brw.1 ' +
      'bto.1 buz.1 bv1.1 bwr.1 bxc.1 bxd.1 bxl.1 by8.1 bzf.1 c19.1 c1t.2 c1v.3 c1w.1 c24.1 c26.1 c2q.2 c2r.1 c2s.6 c2v.2 c2x.1 c31.1 c4s.1 c4v.1 c5m.1 ' +
      'c5r.1 c6a.1 c6f.1 c6i.1 c6m.1 c6n.1 c6q.1 c7g.1 c7k.1 c7l.2 c7m.1 c8a.1 c8i.1 c8k.1 c8n.1 c8z.1 c9a.1 c9e.1 c9f.1 c9h.3 c9z.1 ca3.1 cac.1 cad.2 ' +
      'cl1.1 coe.1 cof.2 cpd.1 cqq.1 cqr.1 cr1.1 cr2.1 crv.2 csn.2 csu.1 ctc.1 ctj.1 ctl.1 cua.1 cub.1 cuj.1 cul.2 cun.2 cv8.1 cv9.1 cva.1 cw3.1 cwb.1 ' +
      'cx5.1 cx7.1 cxc.1 cxz.1 cy1.1 cy4.1 cy6.1 cyu.1 czo.1 czp.1 czx.1 d0g.1 d0k.2 d0m.1 d0p.1 d0x.1 d0y.1 d1c.1 d1m.1 d1o.1 d1u.1 d1x.3 d1z.1 d2c.1 ' +
      'd2o.1 d2t.1 d2u.2 d2v.1 d2x.1 d3e.1 d3m.1 d3o.1 d3p.2 d4n.1 d5w.1 d7w.1 ddl.1 dfv.1 dhr.1 djh.1 dji.2 djj.1 dlb.2 dly.2 dm1.1 dm3.1 dm7.1 dmp.1 ' +
      'dms.1 dmu.1 dmx.1 dmz.1 dn0.1 dn1.1 dnk.1 dno.1 dnv.1 dnx.1 dol.1 dop.1 doq.1 dos.1 dpe.1 dpg.2 dpi.1 dqc.2 dqi.2 dqj.2 dqk.1 dqm.1 dr6.2 dr8.2 ' +
      'dra.1 drb.1 drf.1 dri.1 dsb.1 dsh.1 dt4.1 dt5.1 dt6.1 dtg.1 dti.1 dtj.1 du0.1 du3.1 du8.1 duc.1 dv7.1 dva.1 dvc.1 dw6.2 dx1.1 dyh.1 dyx.1 e15.1 ' +
      'e8g.1 ea9.1 eaa.1 eb2.2 eb3.1 eb4.1 ecv.2 ecx.2 edt.2 edu.1 ee9.1 eed.2 eee.1 ef8.1 efa.2 eg3.2 eg6.1 egy.1 eh2.1 eh4.1 eh6.1 ehx.1 ei7.1 ei8.1 ' +
      'eit.1 eiv.1 eix.1 ej2.1 ej4.1 ej5.1 ej6.1 ej7.2 ej8.2 ejp.1 ejq.1 ejr.1 ejs.1 eju.1 ejw.1 ejx.1 ek0.1 ekl.1 ekm.1 ekn.1 ekr.1 eks.1 ekz.1 elc.1 ' +
      'elf.1 elj.1 eln.1 elr.1 elv.2 elz.1 em8.1 emn.1 emp.1 emq.1 emt.2 emv.1 en6.1 en9.1 enk.1 eno.1 enp.1 enq.1 enr.1 ens.1 eo8.1 eod.1 eom.1 eon.1 ' +
      'eoo.1 ep4.1 epa.1 epi.3 epk.1 epl.1 eq1.1 f0u.1 f1t.1 f1x.1 f2p.1 f2r.1 f3g.1 f3k.2 f3l.1 f3n.1 f4g.1 f5a.1 f5c.1 f5e.1 f5v.1 f5x.1 f5y.1 f67.1 ' +
      'f6a.1 f6b.1 f6o.1 f6p.1 f6q.1 f6r.1 f6v.2 f72.1 f74.1 f75.2 f7l.1 f7n.1 f7r.1 f7s.2 f7z.1 f80.1 f82.1 f8i.1 f8o.1 f8p.1 f8q.2 f8u.2 f9f.1 f9i.1 ' +
      'f9n.1 f9q.1 f9r.1 f9s.1 f9y.1 fa8.1 fan.2 fas.1 fat.1 fbf.1 fbj.1 fbn.1 fbq.1 fc0.1 fc5.1 fc7.1 fc9.1 fch.2 fcl.1 fcz.1 fd0.1 fds.1 fe2.1 fe3.2 ' +
      'fe4.1 fe6.1 fe9.1 feb.1 fef.1 feo.1 fev.1 ff1.2 ff2.1 ff3.2 ff6.1 ffa.2 ffo.1 ffp.1 ffq.2 fft.1 fg4.1 fg7.1 fgv.1 fgy.1 fgz.2 fh0.1 fhp.1 fhq.1 ' +
      'fhv.1 fhw.1 fhz.1 fi0.1 fi1.1 fkq.1 for.1 fw0.1 fwl.1 fxh.1 fxp.1 fxr.1 fxt.1 fxu.1 fxv.1 fy8.1 fyf.3 fz4.1 fz5.1 fz7.1 fza.3 fzb.3 fzc.2 fze.1 ' +
      'fzk.1 g00.2 g03.1 g04.2 g08.2 g09.1 g0h.1 g11.1 g12.1 g13.2 g14.2 g15.2 g1c.1 g1d.1 g1t.1 g20.1 g22.1 g27.1 g28.2 g2c.1 g2x.1 g2y.1 g34.1 g41.1 ' +
      'g4o.1 g4t.1 g4x.1 g4y.1 g51.1 g5c.1 g5e.2 g5l.2 g5m.1 g5n.1 g5w.1 g6h.1 g6i.1 g6k.1 g6n.2 g6r.1 g6v.1 g74.1 g77.1 g78.1 g7j.1 g7n.1 g85.1 g8e.1 ' +
      'g8n.1 g9f.1 g9k.1 g9l.1 g9o.1 g9v.1 gai.1 gaw.1 gb5.1 gbd.1 gbf.1 gbh.1 gbj.1 gca.1 gd8.1 gei.1 gft.1 ghb.1 gj7.1 glu.1 gnk.1 goi.1 gpe.1 gpf.1 ' +
      'gq9.1 gqd.1 gqw.1 grk.1 grn.1 grr.1 grs.2 gs1.1 gsg.3 gsh.2 gsj.1 gso.2 gsp.3 gsz.1 gtd.2 gtg.1 gtj.1 gtk.2 gtl.1 gtm.3 gts.1 gtt.1 gud.1 gui.2 ' +
      'guo.1 gvk.1 gvl.1 gvm.1 gw0.1 gw7.1 gwf.1 gwg.1 gwh.3 gwi.1 gwj.1 gx4.1 gx8.1 gx9.1 gxa.1 gxd.4 gxe.1 gy0.1 gy2.1 gy4.1 gy8.1 gy9.1 gyq.1 gyt.1 ' +
      'gzk.1 gzl.2 gzq.1 gzr.2 gzw.3 gzx.1 h06.1 h0i.1 h0k.1 h0m.1 h0r.1 h0s.2 h0t.2 h1n.1 h1p.1 h1w.1 h2o.1 h2q.1 h2z.1 h3a.1 h3q.1 h4n.1 h4p.1 h4r.1 ' +
      'h5o.2 h5p.1 ham.1 hf8.1 hfy.1 hjb.1 hjc.3 hk1.1 hk8.1 hkw.1 hkx.1 hky.1 hl2.1 hl4.1 hl5.5 hlg.1 hlw.1 hm0.1 hm1.7 hm8.1 hma.1 hmv.1 hmw.2 hmy.2 ' +
      'hmz.1 hn0.1 hnn.1 hnu.1 hny.1 hnz.1 ho0.1 ho1.3 hop.1 hos.1 hov.2 hox.2 hoy.1 hoz.1 hpf.1 hpg.1 hpt.1 hpu.2 hqc.1 hqm.1 hqn.1 hqp.2 hrd.1 hrf.1 ' +
      'hrn.1 hrs.1 hsb.1 hsc.1 ht2.1 ht8.1 ht9.2 hta.1 hts.1 htu.1 hu6.2 hus.1 huz.1 hv3.1 hv4.2 hv9.1 hvt.1 hw1.2 hxb.1 hy0.1 hy2.1 hy3.1 hyx.1 hz2.1 ' +
      'i14.1 i6r.1 i7n.1 i8j.2 i9h.1 ib8.1 ic4.1 icg.1 ich.1 ici.1 icx.1 icy.1 id2.1 idd.1 idj.1 idk.1 idl.1 idm.2 idv.1 iea.1 ied.1 ieg.1 if5.1 if6.1 ' +
      'ifd.1 iff.4 ifg.1 ig5.1 ig9.2 igb.1 igc.1 igd.2 igj.2 ih8.1 ihd.1 ihe.1 ihf.1 ii5.1 iia.1 iid.2 iiu.1 ij3.1 ij5.1 ijq.2 ikk.1 ikm.1 ikx.1 ilm.1 ' +
      'ilr.2 imc.1 imi.1 iml.1 imn.1 ims.1 in9.1 ina.1 inb.1 ine.2 ino.1 io8.1 iog.2 ip5.1 ipa.1 ipd.1 ipf.1 ipl.1 iq2.1 iq3.1 iq8.1 iq9.2 iqa.1 iqb.1 ' +
      'iqe.1 iqi.1 iqj.1 iqk.1 iql.1 iqm.1 iqn.1 ir4.1 ir6.1 ira.1 ird.1 irg.1 irh.3 iri.1 irj.2 is7.1 isd.2 isf.2 it3.1 itb.1 j06.1 j07.1 j09.1 j12.1 ' +
      'j13.1 j2t.1 j3q.1 j3s.1 j5g.1 j61.1 j6q.1 j7l.1 j7w.1 j9f.1 j9p.1 jae.1 jal.1 jaq.1 jar.1 jb8.2 jbb.1 jbc.1 jbk.1 jc5.1 jc6.1 jce.1 jd2.2 jd3.4 ' +
      'jd4.3 jdb.1 jdi.1 jdw.1 je2.1 je7.1 jf2.2 jfo.1 jgm.1 jgq.1 jgv.1 jh0.1 jhy.1 ji4.1 jif.1 jio.1 jit.2 jiv.1 jjc.1 jji.1 jjk.1 jjz.1 jkr.1 jks.1 ' +
      'jkt.1 jku.4 jkv.7 jln.1 jlq.1 jlr.6 jmm.1 jmn.1 jmv.1 jro.1 jso.1 jth.1 jv9.2 jx2.1 jx3.1 jx4.1 jxs.1 jzb.1 jzp.1 k0m.1 k1a.1 k25.1 k2t.1 k37.1 ' +
      'k3q.1 k44.1 k45.1 k5h.1 k5i.3 k5j.1 k5k.1 k6d.1 k6f.3 k6g.1 k6k.1 k7b.2 k7e.1 k7f.1 k7l.1 k84.1 k88.1 k9w.1 kaq.1 kb1.1 kb3.1 kb5.1 kb7.1 kbi.1 ' +
      'kbj.1 kbs.1 kbt.1 kbu.1 kbx.1 kc0.1 kc5.1 kcd.2 kce.2 kcf.1 kcx.1 kd9.2 kdb.7 kdh.1 kdz.1 ke3.1 ke4.1 ke5.2 ke6.2 ke7.2 key.1 kf2.1 kf3.1 kfz.1 ' +
      'kh6.1 kmx.1 knr.1 kns.3 kol.1 kpi.1 krb.1 ks4.1 ksg.1 kso.1 kt5.1 ktl.1 ktw.1 ktz.1 kua.1 kuh.1 kui.1 kuq.1 kv6.1 kvn.1 kw2.1 kw4.1 kw5.1 kw6.1 ' +
      'kwa.1 kx1.1 kx3.1 kx9.1 kxx.1 kxy.1 kxz.2 ky0.1 ky1.1 kyv.1 kyw.1 kyy.1 kz0.1 kzv.3 l0l.1 l0o.1 l0q.1 l14.2 l1d.1 l21.1 l2f.1 l2p.1 l2t.1 l38.1 ' +
      'l3b.1 l3d.2 l3g.1 l3l.2 l3w.1 l48.1 l4c.1 l4h.1 l4k.1 l4m.1 l55.1 l5p.1 l5q.1 l5r.3 l6i.1 l6j.1 l6k.1 l6l.1 l6n.5 l7j.1 l89.1 lff.1 lh3.1 lh4.1 ' +
      'ljr.1 ljs.1 lkj.1 lkn.1 lkp.1 ll1.1 lm0.1 lmo.1 lmy.1 lmz.1 ln0.1 ln7.1 lno.1 lnx.2 lo8.2 lon.1 los.1 lpw.1 lqv.1 lqx.1 lra.1 lrc.2 lrn.1 lrr.1 ' +
      'ls8.1 lt4.1 ltj.1 luh.1 lus.1 luu.1 luz.1 lvk.1 lvs.1 lw4.1 lwk.1 lwl.1 lwp.1 lwv.1 lxa.1 lxj.1 lxt.1 lxv.1 ly7.1 lz0.1 lz3.1 lzy.1 lzz.1 m0v.1 ' +
      'm9l.1 mae.1 mah.1 mba.1 mbc.3 mbf.1 mc6.1 mc8.1 mcg.1 mcj.1 md3.1 mdc.1 mdh.1 mdl.1 mdm.1 mdp.1 me2.1 mea.1 mee.1 meh.1 mei.2 mej.2 mev.1 mf5.1 ' +
      'mfe.1 mg9.1 mgb.2 mgd.1 mge.2 mgl.1 mgo.1 mh0.2 mhh.1 mhi.1 mhj.1 mja.1 mjc.1 ml5.1 mm8.1 mni.1 mo0.2 mo1.2 mo2.1 mo3.1 moj.1 mox.1 mpv.1 mpw.1 ' +
      'mqa.1 mqb.1 mqc.1 mqr.1 mrc.1 mrj.1 n20.1 n3q.1 n3t.1 n4o.1 n56.2 n5j.2 n5l.1 n62.2 n64.1 n6f.1 n6g.1 n6x.1 n6y.1 n6z.2 n70.1 n71.1 n78.1 n7d.1 ' +
      'n7t.1 n7v.4 n7w.1 n7z.1 n88.2 n89.1 n8h.1 n8i.1 n8j.1 n8o.1 n8r.2 n8u.4 n91.1 n95.2 n9f.1 n9r.1 n9z.1 na0.1 nao.1 nau.1 nav.2 nbr.1 nbt.1 ncf.1 ' +
      'ncn.1 nco.1 ncp.1 ndb.1 neh.1 ng0.1 nhc.1 nhf.1 nhh.1 nhu.1 nhv.1 ni8.3 nia.1 nip.1 niq.1 nj6.1 nj7.2 njn.1 nk6.1 nkl.1 ntk.1 nw7.1 nxm.2 nxn.2 ' +
      'ny1.1 ny8.1 nyf.1 nyj.2 nz4.3 nz6.1 nzf.2 nzg.2 nzh.2 o00.3 o01.2 o07.1 o0a.1 o0b.3 o0c.5 o0e.1 o0o.1 o0p.1 o0z.1 o13.1 o14.1 o18.2 o1a.1 o1v.2 ' +
      'o1z.1 o2d.1 o2e.1 o2f.1 o3c.1 o3f.1 o47.1 o48.1 o4a.1 o53.1 o54.2 o5z.1 o60.1 o61.3 o6w.1 o6x.2 o7t.1 o83.1 o8i.1 oa8.1 oaa.2 oad.1 oaq.1 oar.1 ' +
      'oat.1 ob6.1 ob7.1 obp.1 oc4.1 ocg.1 ocj.1 ocz.1 odu.1 oe0.1 ohq.1 ohr.1 ol4.1 opk.1 ops.1 oqo.1 oqq.1 or1.1 orl.1 oro.1 orp.1 orw.6 orx.2 os9.1 ' +
      'osg.1 osh.2 osi.2 osm.1 osr.1 oss.9 ost.5 osu.2 otc.1 otk.1 otl.1 oto.2 otp.7 otq.4 ou1.1 ouk.1 oum.2 oun.1 ouv.1 ouw.1 ouy.2 ovi.1 ovr.1 ovs.1 ' +
      'owo.2 owp.1 owq.1 oxk.1 oxl.2 oxm.1 oxn.1 oyf.1 oyg.2 oyh.3 oyi.4 oyj.1 oyk.1 oz4.1 ozc.2 ozd.2 oze.3 ozf.4 p09.2 p0a.1 p0b.1 p0c.2 p16.1 p2c.1 ' +
      'p2r.1 p36.3 p37.1 p38.1 p3b.1 p3j.1 p3n.3 p40.1 p44.1 p48.1 p4h.2 p4j.1 p4k.3 p4l.1 p4w.1 p4y.3 p5f.2 p5g.2 p5h.1 p5i.1 p5u.1 p6c.2 p6g.2 p7b.1',
  },
]
