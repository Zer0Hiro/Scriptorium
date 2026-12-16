// The desk's colour grade, done inside the tone mapping of every lit material, so it costs no pass.
// It replaces three's empty CustomToneMapping. ACES first, as before. Then the darks are lifted to a warm
// brown instead of falling to black, and the colours are warmed and a little richer.
vec3 CustomToneMapping( vec3 color ) {
	color = ACESFilmicToneMapping( color );
	const vec3 LIFT = vec3( 0.014, 0.007, 0.003 );
	color += LIFT * ( 1.0 - color ) * ( 1.0 - color );
	float luma = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
	color = mix( vec3( luma ), color, 1.10 );
	color *= vec3( 1.03, 1.0, 0.93 );
	return clamp( color, 0.0, 1.0 );
}
