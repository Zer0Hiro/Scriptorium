// The desk's tone curve, in place of three's empty CustomToneMapping, so it costs no pass. It rolls bright
// paint off softly toward white and keeps a little of the straight light, so colours stay as strong as paint.
vec3 CustomToneMapping( vec3 color ) {
	color *= 1.12;
	return clamp( mix( 1.0 - exp( - color * 1.25 ), color, 0.12 ), 0.0, 1.0 );
}
